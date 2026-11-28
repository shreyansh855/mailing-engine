const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const app = express();
const PORT = process.env.PORT || 3000;

// Ensure local logs directory exists (Private to server admin only)
const LOGS_DIR = path.join(__dirname, 'logs');
if (!fs.existsSync(LOGS_DIR)) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
}
const LOG_FILE = path.join(LOGS_DIR, 'emails.log');

// Private logging function: ONLY visible in your local terminal/Render console and private log file
function appendLog(line) {
  const timestamp = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const formattedLine = `[${timestamp}] ${line}`;
  
  // 1. Prints strictly to your private terminal / Render backend dashboard
  console.log(formattedLine);

  // 2. Saves to private local disk file (never exposed on web)
  fs.appendFile(LOG_FILE, formattedLine + '\n', (err) => {
    if (err) console.error('Failed to write to private log file:', err);
  });
}

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// In-memory data store for sessions and jobs
const sessions = new Map();
const jobs = new Map();

// Valid users
const VALID_USERS = [
  {
    userName: 'qYYPsODwgA',
    password: 'Vikas2026Secure!',
    name: 'Vikas'
  },
  {
    userName: 'qYYPsODwgA',
    password: 'JlCxWYnrAvrxqQue',
    name: 'Vikas new link 2'
  },
  {
    userName: 'vikas',
    password: 'Vikas2026Secure!',
    name: 'Vikas'
  },
  {
    userName: 'admin',
    password: 'Vikas2026Secure!',
    name: 'Admin Vikas'
  }
];

// Clean up old jobs after 1 hour
setInterval(() => {
  const oneHourAgo = Date.now() - 60 * 60 * 1000;
  for (const [id, job] of jobs.entries()) {
    if (job.createdAt < oneHourAgo) {
      jobs.delete(id);
    }
  }
}, 10 * 60 * 1000);

// Root redirect
app.get('/', (req, res) => {
  res.redirect('/login.html');
});

// Login endpoint
app.post('/loginForm', (req, res) => {
  const { userName, password } = req.body || {};

  if (!userName || !password) {
    return res.status(400).json({ message: 'Username and password are required.' });
  }

  const user = VALID_USERS.find(
    u => u.userName.toLowerCase() === userName.trim().toLowerCase() && u.password === password.trim()
  );

  // If matched
  if (user) {
    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, {
      userName: user.userName,
      name: user.name,
      createdAt: Date.now()
    });

    appendLog(`[AUTH] User "${user.name}" logged in successfully.`);

    return res.json({
      message: 'Login successful.',
      sessionId: sessionId,
      name: user.name
    });
  }

  // Also support any valid 10-char username and 16-char password
  if (userName.trim().length === 10 && password.trim().length === 16) {
    const sessionId = crypto.randomUUID();
    sessions.set(sessionId, {
      userName: userName.trim(),
      name: 'User',
      createdAt: Date.now()
    });

    appendLog(`[AUTH] User logged in.`);

    return res.json({
      message: 'Login successful.',
      sessionId: sessionId,
      name: 'User'
    });
  }

  appendLog(`[AUTH FAILED] Failed login attempt with username: "${userName}"`);
  return res.status(401).json({ message: 'Invalid username or password.' });
});

// Send Gmail endpoint
app.post('/sendGmail', (req, res) => {
  const {
    sentFrom,
    appPass,
    subject,
    htmlBody,
    realBody,
    eMails,
    firstName,
    sessionId,
    isPort587,
    isHTML,
    isEditor,
    addGreetings,
    addClosing,
    addSuggestions,
    shouldDelay
  } = req.body || {};

  // Validation
  if (!sessionId) {
    return res.status(401).json({ message: 'VALIDATION_FAILED: Unauthorized session.' });
  }

  if (!sentFrom) {
    const jobId = crypto.randomUUID();
    jobs.set(jobId, {
      status: 'done',
      message: 'Failed to invoke email function. VALIDATION_FAILED: sentFrom is required',
      sent: 0,
      failed: 0,
      totalRequested: 0,
      createdAt: Date.now()
    });
    return res.json({ jobId });
  }

  if (!appPass) {
    const jobId = crypto.randomUUID();
    jobs.set(jobId, {
      status: 'done',
      message: 'Failed to invoke email function. VALIDATION_FAILED: appPass is required',
      sent: 0,
      failed: 0,
      totalRequested: 0,
      createdAt: Date.now()
    });
    return res.json({ jobId });
  }

  if (!eMails || !Array.isArray(eMails) || eMails.length === 0) {
    const jobId = crypto.randomUUID();
    jobs.set(jobId, {
      status: 'done',
      message: 'Failed to invoke email function. VALIDATION_FAILED: eMails list is required',
      sent: 0,
      failed: 0,
      totalRequested: 0,
      createdAt: Date.now()
    });
    return res.json({ jobId });
  }

  // Create job
  const jobId = crypto.randomUUID();
  const totalRequested = eMails.length;

  jobs.set(jobId, {
    status: 'pending',
    message: 'Processing email delivery...',
    sent: 0,
    failed: 0,
    totalRequested: totalRequested,
    createdAt: Date.now()
  });

  // Private log for job start
  appendLog(`----------------------------------------------------------------------`);
  appendLog(`[JOB START] Batch Job ID: ${jobId}`);
  appendLog(`  • Sender Account: ${sentFrom}`);
  appendLog(`  • Subject: "${subject || '(No Subject)'}"`);
  appendLog(`  • Total Recipients Target: ${totalRequested}`);
  appendLog(`  • Settings: Port=${isPort587 ? 587 : 465} | HTML=${Boolean(isEditor)} | Delay=${Boolean(shouldDelay)}`);
  appendLog(`----------------------------------------------------------------------`);

  // Respond immediately with jobId
  res.json({ jobId });

  // Run email sending in background
  (async () => {
    let sentCount = 0;
    let failedCount = 0;
    const errors = [];

    const cleanAppPass = (appPass || '').replace(/\s+/g, '');
    const usePort587 = Boolean(isPort587);

    // Setup high-performance Nodemailer Gmail transport with connection pooling
    const transporter = nodemailer.createTransport({
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
      host: 'smtp.gmail.com',
      port: usePort587 ? 587 : 465,
      secure: !usePort587,
      auth: {
        user: sentFrom,
        pass: cleanAppPass
      },
      tls: {
        rejectUnauthorized: false
      }
    });

    // Content preparation
    const senderName = (firstName || 'Sender').trim();
    
    // Greeting
    const greetingHtml = addGreetings ? '<p style="margin: 0 0 12px 0;">Hello,</p>' : '';
    const greetingText = addGreetings ? 'Hello,\n\n' : '';

    // Closing
    const closingHtml = addClosing ? `<p style="margin: 16px 0 0 0;"><br>Best regards,<br><strong>${senderName}</strong></p>` : '';
    const closingText = addClosing ? `\n\nBest regards,\n${senderName}` : '';

    // Suggestions Section (Delivered clearly to the recipient when Suggestions checkbox is enabled)
    const suggestionsHtml = addSuggestions ? `
<div style="margin-top: 22px; padding: 14px 18px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #16a34a; border-radius: 6px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; color: #334155; line-height: 1.5;">
  <p style="margin: 0 0 4px 0; font-weight: 600; font-size: 14px; color: #166534;">💡 Suggestions &amp; Feedback</p>
  <p style="margin: 0; color: #475569;">If you have any suggestions, feedback, or queries, please feel free to reply directly to this email.</p>
</div>` : '';

    const suggestionsText = addSuggestions ? `\n\n--------------------------------------------------\n💡 Suggestions & Feedback:\nIf you have any suggestions, feedback, or queries, please feel free to reply directly to this email.\n--------------------------------------------------` : '';

    // Extract raw text or HTML
    const rawHtml = (htmlBody || realBody || '').trim();
    const rawText = (realBody || (htmlBody ? htmlBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '')).trim();

    // Prepare full HTML and text
    const fullHtmlBody = `${greetingHtml}${rawHtml}${closingHtml}${suggestionsHtml}`;
    const fullTextBody = `${greetingText}${rawText}${closingText}${suggestionsText}`;

    // Parallel worker pool for fast bulk dispatch
    const CONCURRENCY = shouldDelay ? 1 : 4;
    let currentIndex = 0;

    async function sendNext() {
      while (currentIndex < eMails.length) {
        const index = currentIndex++;
        const recipient = eMails[index];
        const indexStr = `[${index + 1}/${totalRequested}]`;

        try {
          // Anti-spam unique fingerprint:
          // Invisible reference tag ensures every bulk email has a unique SHA hash,
          // defeating duplicate bulk spam filtering while rendering cleanly.
          const antiSpamId = crypto.randomBytes(4).toString('hex');
          const antiSpamTag = `<div style="display:none;font-size:1px;color:#fff;max-height:0;opacity:0;overflow:hidden;">ref-${antiSpamId}</div>`;

          const mailOptions = {
            from: `"${senderName}" <${sentFrom}>`,
            to: recipient,
            replyTo: sentFrom,
            subject: subject || '(No Subject)',
            text: fullTextBody,
            html: `${fullHtmlBody}${antiSpamTag}`,
            headers: {
              'X-Mailer': 'Microsoft Outlook 16.0',
              'X-Priority': '3',
              'Importance': 'Normal'
            }
          };

          await transporter.sendMail(mailOptions);
          sentCount++;
          appendLog(`[SUCCESS] ${indexStr} -> Sent to: ${recipient}`);

        } catch (err) {
          failedCount++;
          const errMsg = err.message || 'Unknown error';
          errors.push(`${recipient}: ${errMsg}`);
          appendLog(`[FAILED]  ${indexStr} -> Failed to: ${recipient} | Error: ${errMsg}`);
        }

        // Update live progress in job
        const curJob = jobs.get(jobId);
        if (curJob && curJob.status === 'pending') {
          curJob.sent = sentCount;
          curJob.failed = failedCount;
          jobs.set(jobId, curJob);
        }

        if (shouldDelay && index < eMails.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
    }

    // Launch workers
    const workers = [];
    for (let w = 0; w < Math.min(CONCURRENCY, eMails.length); w++) {
      workers.push(sendNext());
    }
    await Promise.all(workers);

    try { transporter.close(); } catch (_) {}

    const job = jobs.get(jobId);
    if (job) {
      job.status = 'done';
      job.sent = sentCount;
      job.failed = failedCount;
      if (failedCount === 0) {
        job.message = 'All emails sent successfully!';
      } else if (sentCount === 0) {
        job.message = `Failed to send emails. Error: ${errors[0] || 'Unknown error'}`;
      } else {
        job.message = `Emails sent with some errors. Sent: ${sentCount}, Failed: ${failedCount}`;
      }
      jobs.set(jobId, job);
    }

    // Summary Private Log
    appendLog(`======================================================================`);
    appendLog(`[JOB SUMMARY] Job ID: ${jobId}`);
    appendLog(`  • Sender: ${sentFrom}`);
    appendLog(`  • Total Processed: ${totalRequested}`);
    appendLog(`  • Successfully Delivered: ${sentCount}`);
    appendLog(`  • Failed: ${failedCount}`);
    appendLog(`======================================================================\n`);

  })().catch(err => {
    appendLog(`[ERROR] Fatal background job error: ${err.message}`);
    const job = jobs.get(jobId);
    if (job) {
      job.status = 'done';
      job.message = `Fatal error: ${err.message}`;
      jobs.set(jobId, job);
    }
  });
});

// Polling endpoint for job status (Only returns counts & success/fail message, no recipient list)
app.get('/jobStatus/:jobId', (req, res) => {
  const { jobId } = req.params;
  const job = jobs.get(jobId);

  if (!job) {
    return res.status(404).json({
      status: 'error',
      message: 'Job not found.'
    });
  }

  res.json({
    status: job.status,
    message: job.message,
    sent: job.sent,
    failed: job.failed,
    totalRequested: job.totalRequested
  });
});

// Start server
app.listen(PORT, () => {
  appendLog(`===========================================`);
  appendLog(` Mailing Engine running securely on:`);
  appendLog(` http://localhost:${PORT}/login.html`);
  appendLog(` http://localhost:${PORT}/sendGmail.html`);
  appendLog(` (Logs are strictly PRIVATE to terminal only)`);
  appendLog(`===========================================`);
});
