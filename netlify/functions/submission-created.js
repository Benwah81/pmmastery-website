const sgMail = require('@sendgrid/mail');
const crypto = require('crypto');

/**
 * Generate a forge-proof unsubscribe URL.
 *
 * Token must match the format used by routes/unsubscribe_routes.py:
 *   HMAC-SHA256(email_lowercased, SECRET_KEY) truncated to first 32 hex chars.
 *
 * Requires UNSUBSCRIBE_SECRET env var to be set to the same value as the
 * Flask app's SECRET_KEY. If not set, falls back to an empty string which
 * generates a token that won't validate - intentional fail-safe so misconfig
 * is obvious during testing.
 */
function generateUnsubscribeUrl(email) {
  const secret = process.env.UNSUBSCRIBE_SECRET || '';
  const normalized = (email || '').trim().toLowerCase();
  const token = crypto
    .createHmac('sha256', secret)
    .update(normalized)
    .digest('hex')
    .substring(0, 32);
  return `https://app.pmmastery.app/unsubscribe?email=${encodeURIComponent(email || '')}&token=${token}`;
}

// Lead-form names go into emails sent to whatever address the visitor typed,
// so a name is never trusted. Same rules as the app's signup form
// (routes/auth_routes.py is_valid_name, added after the 2026-11-15 bot attack):
// 60 characters max, no links, no $, no < or >.
const SPAM_NAME = /(https?:|www\.|:\/\/|\.(vip|com|net|org|io|xyz|ru|top|app)\b|\$|<|>)/i;

function cleanName(raw) {
  if (raw === undefined || raw === null) return 'PMP Student';
  const name = String(raw).replace(/\s+/g, ' ').trim();
  if (!name) return 'PMP Student';
  if (Array.from(name).length > 60 || SPAM_NAME.test(name)) return 'there';
  return name;
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function reportFailure(stage, formName, email, err) {
  try {
    const key = process.env.COURSE_API_KEY;
    if (!key) { console.error('reportFailure: COURSE_API_KEY not set, cannot alert'); return; }
    const detail = (err && (err.response && err.response.body ? JSON.stringify(err.response.body) : (err.message || String(err)))) || 'unknown';
    const res = await fetch('https://app.pmmastery.app/api/lead-pipeline-alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
      body: JSON.stringify({ stage, form: formName || 'unknown', email: email || '', error: detail.slice(0, 1000) })
    });
    console.log(`Failure alert sent: ${res.status}`);
  } catch (alertErr) {
    console.error('reportFailure itself failed:', alertErr);
  }
}

async function handle(event, context) {
  const payload = JSON.parse(event.body).payload;
  const email = payload.data.email;
  // name is cleaned for storage and the app API; safeName / safeEmail are the
  // only forms that may be written into email HTML.
  const name = cleanName(payload.data.name);
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const formName = payload.form_name;
  const unsubscribeUrl = generateUnsubscribeUrl(email);

  console.log(`Form submission received: ${formName} from ${email} (${name})`);

  // Set SendGrid API key
  sgMail.setApiKey(process.env.SENDGRID_API_KEY);

  // Build email based on form type
  let msg;

  if (formName === '5day-course') {
    // 5-Day Course signup — send Day 1 welcome
    msg = {
      to: email,
      from: { email: 'ben@pmmastery.app', name: 'Ben from PM Mastery' },
      replyTo: 'support@pmmastery.app',
      subject: 'Day 1: A quarter of the 2026 exam is hiding in plain sight',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="text-align: center; padding: 20px 0;">
            <h1 style="color: #3B4C8B; margin: 0;">PM Mastery</h1>
            <p style="color: #C9A55C; font-weight: 600; margin: 5px 0 0;">5 Days to PMP Readiness</p>
          </div>

          <div style="background: linear-gradient(135deg, #3498DB 0%, #2980B9 100%); color: white; padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 24px;">
            <h2 style="margin: 0 0 10px; color: white;">Day 1: A quarter of the 2026 exam is hiding in plain sight</h2>
            <p style="margin: 0; opacity: 0.9;">Hey ${safeName}! Welcome to the course. Let's start with the change nobody's prepping for.</p>
          </div>

          <div style="padding: 0 10px; color: #333; line-height: 1.7;">
            <p>Here's the 2026 exam breakdown by domain:</p>

            <ul>
              <li><strong>People — 33%</strong> (team leadership, conflict, stakeholders)</li>
              <li><strong>Process — 41%</strong> (planning and executing across predictive and agile)</li>
              <li><strong>Business Environment — 26%</strong> (benefits realization, compliance, org change)</li>
            </ul>

            <p>Look at that last one. Business Environment used to be 8% of the exam. In 2026 it's 26%, more than triple. It's now a bigger slice than People.</p>

            <p>Here's why that matters to you today: almost every prep book and question bank still in circulation was built for the old 8%. They treat Business Environment as a footnote, a handful of questions you could half-skip and still pass. On the 2026 exam, that's roughly one in four questions you're walking in unprepared for. You can be strong on People and Process and still fail on the domain everyone else is ignoring.</p>

            <p>That's the gap this course is going to close.</p>

            <h3 style="color: #3B4C8B;">The other shift: PMBOK 8th Edition</h3>
            <p>The 2026 exam references PMBOK 8, which restructures things around <strong>6 Principles</strong> and <strong>7 Performance Domains</strong> instead of the old process-group model. It's more principle-based and less about memorizing prescriptive steps. Practically, that means more questions asking <em>why</em> a decision is right, not <em>what</em> the textbook step is.</p>

            <h3 style="color: #3B4C8B;">What to do with this</h3>
            <p>Put real study time into Business Environment instead of skimming it, get comfortable with agile and hybrid scenarios (a large share of the exam now), and practice reasoning through the why behind decisions. That's what the 2026 exam rewards.</p>

            <p>The fastest way to feel where your gaps actually are is to answer real questions. Start free, 100 included:</p>
          </div>

          <div style="text-align: center; margin: 24px 0;">
            <a href="https://app.pmmastery.app/auth/register?utm_source=5day_course&utm_medium=email&utm_campaign=day1"
               style="display: inline-block; background: #3B4C8B; color: white; padding: 14px 30px; border-radius: 8px; text-decoration: none; font-weight: 600;">
              Start Practicing Free — 100 Questions Included
            </a>
          </div>

          <div style="padding: 0 10px;">
            <div style="background: #f0f4ff; padding: 16px; border-radius: 8px; margin: 0 0 20px; border-left: 4px solid #3498DB; color: #333; line-height: 1.7;">
              <strong>Tomorrow:</strong> the formulas you actually need on exam day. EVM, PERT, EMV, and memory tricks to lock them in.
            </div>
          </div>

          <div style="text-align: center; color: #999; font-size: 0.8rem; padding-top: 20px; border-top: 1px solid #eee;">
            <p style="margin: 4px 0;"><strong>PM Mastery Solutions, LLC</strong></p>
            <p style="margin: 4px 0;">New Orleans, LA 70115</p>
            <p style="margin: 12px 0 4px;"><a href="https://pmmastery.app" style="color: #C9A55C;">pmmastery.app</a> &nbsp;|&nbsp; <a href="${unsubscribeUrl}" style="color: #C9A55C;">Unsubscribe</a></p>
            <p style="margin: 8px 0 0; font-size: 0.75rem;">You signed up for the 5 Days to PMP Readiness course at pmmastery.app.</p>
          </div>
        </div>
      `
    };

  } else if (formName === 'cheatsheet' || formName === 'exit-popup' || formName === 'newsletter') {
    // Cheat sheet / newsletter forms — send cheat sheet PDF
    msg = {
      to: email,
      from: { email: 'ben@pmmastery.app', name: 'Ben from PM Mastery' },
      replyTo: 'support@pmmastery.app',
      subject: 'Your Free PMP Cheat Sheet is Here!',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="text-align: center; padding: 20px 0;">
            <h1 style="color: #3B4C8B; margin: 0;">PM Mastery</h1>
            <p style="color: #C9A55C; font-weight: 600; margin: 5px 0 0;">Your PMP Exam Prep Partner</p>
          </div>

          <div style="background: linear-gradient(135deg, #3B4C8B 0%, #5D6FB5 100%); color: white; padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 24px;">
            <h2 style="margin: 0 0 10px; color: white;">Hey ${safeName}! Your cheat sheet is ready.</h2>
            <p style="margin: 0; opacity: 0.9;">Everything you need on 4 pages for the 2026 PMP exam.</p>
          </div>

          <div style="background: #f8f9fc; padding: 24px; border-radius: 8px; border-left: 4px solid #C9A55C; margin-bottom: 24px;">
            <h3 style="color: #3B4C8B; margin: 0 0 12px;">What's in your cheat sheet:</h3>
            <ul style="color: #444; line-height: 1.8; padding-left: 20px; margin: 0;">
              <li>All EVM formulas (PV, EV, AC, CPI, SPI, EAC, ETC, VAC, TCPI)</li>
              <li>PERT estimation formula</li>
              <li>6 PMBOK 8th Edition Principles</li>
              <li>7 Performance Domains</li>
              <li>2026 ECO domain weights (People 33%, Process 41%, BE 26%)</li>
              <li>Exam day tips and strategies</li>
            </ul>
          </div>

          <div style="text-align: center; margin-bottom: 24px;">
            <a href="https://pmmastery.app/PM_Mastery_2026_PMP_Cheat_Sheet.pdf"
               style="display: inline-block; background: linear-gradient(135deg, #C9A55C, #d4b36f); color: #3B4C8B; padding: 16px 40px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 1.1rem;">
              Download Your Cheat Sheet
            </a>
          </div>

          <div style="background: #fff; padding: 20px; border: 2px solid #C9A55C; border-radius: 8px; text-align: center; margin-bottom: 24px;">
            <h3 style="color: #3B4C8B; margin: 0 0 8px;">Ready to go deeper?</h3>
            <p style="color: #666; margin: 0 0 16px;">Try 3 questions in the 2026 format, free and no signup. Like them? 100 more are free with an account, each with a full explanation and an Exam Tip.</p>
            <a href="https://app.pmmastery.app/try?utm_source=cheatsheet&utm_medium=email&utm_campaign=lead_magnet"
               style="display: inline-block; background: #3B4C8B; color: white; padding: 12px 30px; border-radius: 8px; text-decoration: none; font-weight: 600;">
              Try 3 free questions
            </a>
          </div>

          <div style="text-align: center; color: #999; font-size: 0.8rem; padding-top: 20px; border-top: 1px solid #eee;">
            <p style="margin: 4px 0;"><strong>PM Mastery Solutions, LLC</strong></p>
            <p style="margin: 4px 0;">New Orleans, LA 70115</p>
            <p style="margin: 12px 0 4px;"><a href="https://pmmastery.app" style="color: #C9A55C;">pmmastery.app</a> &nbsp;|&nbsp; <a href="${unsubscribeUrl}" style="color: #C9A55C;">Unsubscribe</a></p>
            <p style="margin: 8px 0 0; font-size: 0.75rem;">You signed up for the free PM Mastery cheat sheet at pmmastery.app.</p>
          </div>
        </div>
      `
    };

  } else if (formName === 'blog-newsletter') {
    // Blog newsletter — send welcome + cheat sheet
    msg = {
      to: email,
      from: { email: 'ben@pmmastery.app', name: 'Ben from PM Mastery' },
      replyTo: 'support@pmmastery.app',
      subject: 'Welcome to the PM Mastery Newsletter!',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="text-align: center; padding: 20px 0;">
            <h1 style="color: #3B4C8B; margin: 0;">PM Mastery</h1>
            <p style="color: #C9A55C; font-weight: 600; margin: 5px 0 0;">Your PMP Exam Prep Partner</p>
          </div>

          <div style="background: linear-gradient(135deg, #3B4C8B 0%, #5D6FB5 100%); color: white; padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 24px;">
            <h2 style="margin: 0 0 10px; color: white;">You're on the list!</h2>
            <p style="margin: 0; opacity: 0.9;">Weekly PMP strategies and study tips, straight to your inbox.</p>
          </div>

          <div style="padding: 0 10px; color: #333; line-height: 1.7;">
            <p>Thanks for subscribing! As a welcome gift, here's our free 2-page PMP cheat sheet:</p>
          </div>

          <div style="text-align: center; margin: 24px 0;">
            <a href="https://pmmastery.app/PM_Mastery_2026_PMP_Cheat_Sheet.pdf"
               style="display: inline-block; background: linear-gradient(135deg, #C9A55C, #d4b36f); color: #3B4C8B; padding: 16px 40px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 1.1rem;">
              Download Your Cheat Sheet
            </a>
          </div>

          <div style="text-align: center; margin: 24px 0;">
            <a href="https://app.pmmastery.app/auth/register?utm_source=blog_newsletter&utm_medium=email&utm_campaign=welcome"
               style="display: inline-block; background: #3B4C8B; color: white; padding: 14px 30px; border-radius: 8px; text-decoration: none; font-weight: 600;">
              Start Practicing Free — 100 Questions Included
            </a>
          </div>

          <div style="text-align: center; color: #999; font-size: 0.8rem; padding-top: 20px; border-top: 1px solid #eee;">
            <p style="margin: 4px 0;"><strong>PM Mastery Solutions, LLC</strong></p>
            <p style="margin: 4px 0;">New Orleans, LA 70115</p>
            <p style="margin: 12px 0 4px;"><a href="https://pmmastery.app" style="color: #C9A55C;">pmmastery.app</a> &nbsp;|&nbsp; <a href="${unsubscribeUrl}" style="color: #C9A55C;">Unsubscribe</a></p>
            <p style="margin: 8px 0 0; font-size: 0.75rem;">You subscribed to the PM Mastery blog newsletter.</p>
          </div>
        </div>
      `
    };

  } else if (formName === 'app-worksheet') {
    // PMP application worksheet lead magnet - send worksheet PDF link
    msg = {
      to: email,
      from: { email: 'ben@pmmastery.app', name: 'Ben from PM Mastery' },
      replyTo: 'support@pmmastery.app',
      subject: 'Your PMP application worksheet',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="text-align: center; padding: 20px 0;">
            <h1 style="color: #3B4C8B; margin: 0;">PM Mastery</h1>
            <p style="color: #C9A55C; font-weight: 600; margin: 5px 0 0;">Your PMP Exam Prep Partner</p>
          </div>

          <div style="background: linear-gradient(135deg, #3B4C8B 0%, #5D6FB5 100%); color: white; padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 24px;">
            <h2 style="margin: 0 0 10px; color: white;">Hey ${safeName}! Your worksheet is ready.</h2>
            <p style="margin: 0; opacity: 0.9;">Plan your PMP application on paper before you type it into PMI's form.</p>
          </div>

          <div style="background: #f8f9fc; padding: 24px; border-radius: 8px; border-left: 4px solid #C9A55C; margin-bottom: 24px;">
            <h3 style="color: #3B4C8B; margin: 0 0 12px;">What's inside:</h3>
            <ul style="color: #444; line-height: 1.8; padding-left: 20px; margin: 0;">
              <li>Which education path you're on and how many months you need</li>
              <li>A log for counting your non-overlapping months</li>
              <li>A planner for drafting each project summary</li>
              <li>A tracker for your 35 training hours, plus what PMI asks for in an audit</li>
            </ul>
          </div>

          <div style="text-align: center; margin-bottom: 24px;">
            <a href="https://pmmastery.app/PM_Mastery_PMP_Application_Worksheet.pdf"
               style="display: inline-block; background: linear-gradient(135deg, #C9A55C, #d4b36f); color: #3B4C8B; padding: 16px 40px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 1.1rem;">
              Download Your Worksheet
            </a>
          </div>

          <div style="background: #fff; padding: 20px; border: 2px solid #C9A55C; border-radius: 8px; text-align: center; margin-bottom: 24px;">
            <h3 style="color: #3B4C8B; margin: 0 0 8px;">When you're approved, start here</h3>
            <p style="color: #666; margin: 0 0 16px;">PM Mastery has 4,000+ questions and full mock exams built for the 2026 PMP exam.</p>
            <a href="https://app.pmmastery.app/auth/register?utm_source=app_worksheet&utm_medium=email&utm_campaign=lead_magnet"
               style="display: inline-block; background: #3B4C8B; color: white; padding: 12px 30px; border-radius: 8px; text-decoration: none; font-weight: 600;">
              Start Free - 100 Questions Included
            </a>
          </div>

          <div style="text-align: center; color: #999; font-size: 0.8rem; padding-top: 20px; border-top: 1px solid #eee;">
            <p style="margin: 4px 0;"><strong>PM Mastery Solutions, LLC</strong></p>
            <p style="margin: 4px 0;">New Orleans, LA 70115</p>
            <p style="margin: 12px 0 4px;"><a href="https://pmmastery.app" style="color: #C9A55C;">pmmastery.app</a> &nbsp;|&nbsp; <a href="${unsubscribeUrl}" style="color: #C9A55C;">Unsubscribe</a></p>
            <p style="margin: 8px 0 0; font-size: 0.75rem;">You requested the free PMP application worksheet at pmmastery.app.</p>
          </div>
        </div>
      `
    };

  } else {
    console.log(`Unhandled form: ${formName}`);
    return { statusCode: 200, body: `Skipped: unhandled form '${formName}'` };
  }

  // Also send lead notification to Ben
  const notifyMsg = {
    to: 'ben@pmmastery.app',
    from: { email: 'noreply@pmmastery.app', name: 'PM Mastery' },
    subject: `New PM Mastery Lead: ${formName}`,
    html: `
      <div style="font-family: Arial, sans-serif; padding: 20px;">
        <h2 style="color: #3B4C8B;">New Lead from ${formName}</h2>
        <p><strong>Name:</strong> ${safeName}</p>
        <p><strong>Email:</strong> ${safeEmail}</p>
        <p><strong>Form:</strong> ${formName}</p>
        <p><strong>Time:</strong> ${new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' })}</p>
      </div>
    `
  };

  try {
    // Send both: the user email and the notification to Ben
    await Promise.all([
      sgMail.send(msg),
      sgMail.send(notifyMsg)
    ]);
    console.log(`Emails sent for ${formName}: user=${email}, notification=ben@pmmastery.app`);

    // For 5-day course signups, register in Railway DB so cron can send Days 2-5
    if (formName === '5day-course') {
      try {
        const courseApiKey = process.env.COURSE_API_KEY;
        if (courseApiKey) {
          const response = await fetch('https://app.pmmastery.app/api/course-signup', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': courseApiKey
            },
            body: JSON.stringify({ email, name, source: '5day-course' })
          });
          const result = await response.json();
          console.log(`Course signup registered: ${JSON.stringify(result)}`);
          if (!response.ok) { await reportFailure('registration', formName, email, new Error(`HTTP ${response.status}: ${JSON.stringify(result)}`)); }
        } else {
          console.warn('COURSE_API_KEY not set, skipping course signup registration');
        }
      } catch (regError) {
        // Don't fail the whole function if registration fails
        console.error('Course signup registration error:', regError);
        await reportFailure('registration', formName, email, regError);
      }
    }

    // For cheatsheet / exit-popup / blog-newsletter signups, register in Railway DB
    // so the cron-driven nurture flow (cheatsheet email1 and email2) handles
    // the +24h and +72h follow-ups. Day 1 (cheat sheet delivery) is the only
    // email this function still sends for these forms.
    if (formName === 'cheatsheet' || formName === 'exit-popup' || formName === 'blog-newsletter') {
      try {
        const courseApiKey = process.env.COURSE_API_KEY;
        if (courseApiKey) {
          const response = await fetch('https://app.pmmastery.app/api/cheatsheet-signup', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': courseApiKey
            },
            body: JSON.stringify({ email, name })
          });
          const result = await response.json();
          console.log(`Cheatsheet signup registered: ${JSON.stringify(result)}`);
          if (!response.ok) { await reportFailure('registration', formName, email, new Error(`HTTP ${response.status}: ${JSON.stringify(result)}`)); }
        } else {
          console.warn('COURSE_API_KEY not set, skipping cheatsheet signup registration');
        }
      } catch (regError) {
        // Don't fail the whole function if registration fails
        console.error('Cheatsheet signup registration error:', regError);
        await reportFailure('registration', formName, email, regError);
      }
    }

    if (formName === 'app-worksheet') {
      try {
        const courseApiKey = process.env.COURSE_API_KEY;
        if (courseApiKey) {
          const response = await fetch('https://app.pmmastery.app/api/course-signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-API-Key': courseApiKey },
            body: JSON.stringify({ email, name, source: 'app-helper' })
          });
          const result = await response.json();
          console.log(`Worksheet signup registered: ${JSON.stringify(result)}`);
          if (!response.ok) { await reportFailure('registration', formName, email, new Error(`HTTP ${response.status}: ${JSON.stringify(result)}`)); }
        } else {
          console.warn('COURSE_API_KEY not set, skipping worksheet signup registration');
        }
      } catch (regError) {
        console.error('Worksheet signup registration error:', regError);
        await reportFailure('registration', formName, email, regError);
      }
    }

    return { statusCode: 200, body: 'Emails sent successfully' };
  } catch (error) {
    console.error('SendGrid error:', error.response ? error.response.body : error);
    await reportFailure('sendgrid', formName, email, error);
    return { statusCode: 500, body: 'Failed to send email' };
  }
}

exports.handler = async function(event, context) {
  try {
    return await handle(event, context);
  } catch (err) {
    let formName = 'unknown', email = '';
    try { const p = JSON.parse(event.body).payload; formName = p.form_name; email = p.data && p.data.email; } catch (_) {}
    console.error('Unhandled error in submission-created:', err);
    await reportFailure('unhandled', formName, email, err);
    return { statusCode: 500, body: 'Unhandled error' };
  }
};
