// controllers/autoNightoutController.js
// First, install required libraries for enhanced efficiency:
// npm install bull node-cron googleapis
// Bull provides Redis-based job queues with built-in retries, concurrency control, rate limiting,
// delayed jobs, and failure handling. It's perfect for distributed workers and intelligent retry logic.
// node-cron for scheduling the daily auto-trigger and periodic checker.
// googleapis for OAuth2 refresh token handling.
// This extends your existing nightout controller.
const Queue = require('bull');
const cron = require('node-cron');
const AutoNightoutSwitch = require('../models/AutoNightoutSwitch');
const NightoutLog = require('../models/NightoutLog');
const EmailLog = require('../models/EmailLog');
const User = require('../models/User'); // Import User model for refresh token
const { getIo } = require('../socket');
const { Sequelize, Op, QueryTypes } = require('sequelize');
const sequelize = require('../config/database');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
dayjs.extend(utc);
dayjs.extend(timezone);
const nodemailer = require('nodemailer');
const google = require('googleapis'); // For OAuth2 token management
require('dotenv').config();

// Table names from models to avoid hardcoding
const NightoutLogTable = NightoutLog.getTableName();
const EmailLogTable = EmailLog.getTableName();

// Existing Redis setup (keep as is)
const REDIS_URL = `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || 6379}`;
const REDIS_PASSWORD = process.env.REDIS_PASSWORD || undefined;
// Bull Queue setup for nightout emails (replaces manual Redis list for better control)
const emailQueue = new Queue('nightout:email_queue', REDIS_URL, {
  redis: {
    password: REDIS_PASSWORD,
  },
  defaultJobOptions: {
    removeOnComplete: 100, // Keep last 100 completed jobs
    removeOnFail: 50, // Keep last 50 failed jobs
    attempts: 3, // Max retries (total attempts = 1 + attempts)
    backoff: {
      type: 'exponential',
      delay: 1000, // Base delay 1s
    },
    timeout: 30000, // 30s timeout per job
  },
  limiter: {
    max: 10, // Global rate limit: max 10 jobs/min to respect SMTP limits (adjust based on your SMTP provider)
    duration: 60000,
  },
  settings: {
    stalledInterval: 30000, // Check stalled jobs every 30s
    maxStalledCount: 1, // Fail after 1 stall
  },
});
// Verify queue connection
emailQueue.on('error', (err) => {
  console.error('Email Queue Error:', err);
  // Notify admin/user via socket or email
  const io = getIo();
  io.emit('autoNightoutError', { message: 'Queue connection failed', error: err.message });
});
// Progress and completion events (for boss notifications)
emailQueue.on('progress', (job, progress) => {
  const io = getIo();
  io.emit('nightoutEmailProgress', { jobId: job.id, progress });
});
emailQueue.on('completed', (job, result) => {
  console.log(`Job ${job.id} completed for NightoutLog ${result.id}`);
  const io = getIo();
  io.emit('nightoutEmailSuccess', { jobId: job.id, result });
});
emailQueue.on('failed', (job, err) => {
  console.error(`Job ${job.id} failed after retries:`, err);
  const io = getIo();
  io.emit('nightoutEmailFailure', { jobId: job.id, nightoutId: job.data.id, error: err.message });
  // Additional user notification for permanent failures
  notifyUserOnPermanentFailure(job.data.id, err.message);
});
// Existing SMTP setup (keep as is)
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587', 10);
const EMAIL_USER = process.env.EMAIL_NIGHT;
const EMAIL_PASS = process.env.EMAIL_NIGHT_PASS;
let fallbackTransporter = null;
if (EMAIL_USER && EMAIL_PASS) {
  fallbackTransporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: EMAIL_USER,
      pass: EMAIL_PASS,
    },
    tls: {
      rejectUnauthorized: false,
    },
  });
  fallbackTransporter.verify().then(() => {
    if (process.env.DEBUG === '1') console.log('SMTP fallback transporter verified');
  }).catch((err) => {
    console.warn('SMTP fallback transporter verify failed:', err.message);
  });
} else {
  console.warn('EMAIL_NIGHT / EMAIL_NIGHT_PASS not set — email functionality disabled.');
}
/**
 * Creates a nodemailer transporter using OAuth2 with refresh token for the specified user.
 * Refreshes access token if needed using googleapis.
 * @param {Object} options - { refreshToken, userEmail }
 * @returns {Promise<{transporter: nodemailer.Transporter, fromEmail: string}>} - OAuth2 transporter and from email or throws if fails
 */
async function createTransporterForUser({ refreshToken, userEmail }) {
  if (!refreshToken || !userEmail) {
    throw new Error('Missing refreshToken or userEmail for OAuth2 setup');
  }
  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    'https://developers.google.com/oauthplayground' // Redirect URI (not used for refresh)
  );
  oauth2Client.setCredentials({ refresh_token: refreshToken });
  try {
    // Get fresh access token (auto-refreshes if expired)
    const { token } = await oauth2Client.getAccessToken();
    if (!token || !token.access_token) {
      throw new Error('Failed to obtain access token');
    }
    // Create OAuth2 transporter
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        type: 'OAuth2',
        user: userEmail,
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        refreshToken: refreshToken,
        accessToken: token.access_token,
      },
      tls: {
        rejectUnauthorized: false,
      },
    });
    // Quick verify
    await transporter.verify();
    if (process.env.DEBUG === '1') console.log('OAuth2 transporter verified for', userEmail);
    return { transporter, fromEmail: userEmail };
  } catch (err) {
    console.warn('OAuth2 setup failed for', userEmail, ':', err.message);
    throw err; // Will trigger fallback
  }
}
/**
 * Fetches the user with email 'report@flame.edu.in' and creates OAuth2 transporter.
 * Falls back to app password if OAuth fails or if env vars not set.
 * @returns {Promise<{transporter: nodemailer.Transporter, fromEmail: string}>} - Transporter and from email (OAuth or fallback)
 */
async function getTransporterForAutoNightoutEmails() {
  // Check if OAuth env vars are set; if not, use fallback directly
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    console.warn('GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET not set, using fallback transporter');
    if (!fallbackTransporter) {
      throw new Error('Fallback transporter not available');
    }
    return { transporter: fallbackTransporter, fromEmail: EMAIL_USER };
  }
  try {
    // Fetch specific user for OAuth
    const user = await User.findOne({ where: { email: 'report@flame.edu.in' } });
    if (user && user.refresh_token) {
      return await createTransporterForUser({
        refreshToken: user.refresh_token,
        userEmail: user.email,
      });
    } else {
      throw new Error('No refresh token found for report@flame.edu.in');
    }
  } catch (oauthErr) {
    console.warn('OAuth fallback triggered:', oauthErr.message);
    if (!fallbackTransporter) {
      throw new Error('Fallback transporter not available');
    }
    return { transporter: fallbackTransporter, fromEmail: EMAIL_USER };
  }
}
// Raw SQL insert for EmailLog
async function createEmailLog(data) {
  const query = `
    INSERT INTO \`${EmailLogTable}\` (
      \`nightout_log_id\`, \`cvue\`, \`studentName\`, \`to_email\`, \`cc_email\`,
      \`subject\`, \`body\`, \`success\`, \`error_message\`, \`sent_at\`, \`sent_for_date\`
    ) VALUES (
      :nightoutLogId, :cvue, :studentName, :toEmail, :ccEmail,
      :subject, :body, :success, :errorMessage, :sentAt, :sentForDate
    )
  `;
  await sequelize.query(query, {
    replacements: data,
    type: QueryTypes.INSERT
  });
}
// Send failure notification to sysadmin
async function sendFailureNotificationToAdmin(nightoutId, error, studentName, cvue, toEmail) {
  const body = `Dear Sysadmin,
The nightout notification email for the following student failed to send permanently:
- Student Name: ${studentName || 'N/A'}
- CVUE: ${cvue}
- Nightout Log ID: ${nightoutId}
- Intended Recipient: ${toEmail || 'N/A'}
- Reason: ${error}
Please follow up with the student/parent as needed.
This is a system generated alert.
FLAME University.`;
  const mailOptions = {
    to: 'sysadmin@flame.edu.in',
    subject: `Nightout Email Permanent Failure - ${studentName || 'Student'} (${cvue})`,
    text: body,
  };
  try {
    const { transporter, fromEmail } = await getTransporterForAutoNightoutEmails();
    mailOptions.from = fromEmail;
    await transporter.sendMail(mailOptions);
    console.log(`Failure notification sent to sysadmin for NightoutLog ${nightoutId}`);
  } catch (sendErr) {
    console.error('Failed to send failure notification to sysadmin:', sendErr);
  }
}
// Enhanced attemptSendWithRetries with intelligent error classification
// Returns: { success: bool, info?, error?, isPermanent: bool }
async function attemptSendWithRetries(mailOptions, attemptsLeft = 3, baseDelayMs = 1000) {
  let lastErr = null;
  let transporterConfig;
  try {
    transporterConfig = await getTransporterForAutoNightoutEmails();
    mailOptions.from = transporterConfig.fromEmail;
  } catch (transErr) {
    console.warn('Failed to create OAuth transporter, using fallback:', transErr.message);
    if (!fallbackTransporter) {
      throw new Error('No transporter available');
    }
    transporterConfig = { transporter: fallbackTransporter, fromEmail: EMAIL_USER };
    mailOptions.from = EMAIL_USER;
  }
  const transporter = transporterConfig.transporter;
  while (attemptsLeft > 0) {
    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, info, isPermanent: false };
    } catch (err) {
      lastErr = err;
      attemptsLeft--;
      if (attemptsLeft === 0) break;
      // Intelligent classification
      const isPermanent = classifyEmailError(err);
      if (isPermanent) {
        return { success: false, error: err, isPermanent: true };
      }
      // Transient: exponential backoff
      const delay = baseDelayMs * Math.pow(2, 3 - attemptsLeft); // Backoff based on remaining
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  return { success: false, error: lastErr, isPermanent: classifyEmailError(lastErr) };
}
// Classify errors: permanent if invalid recipient, auth fail, etc.
function classifyEmailError(err) {
  const msg = (err.response?.message || err.message || '').toLowerCase();
  const code = err.response?.code || err.code || '';
  // Permanent errors: 550 (user unknown), 553 (invalid addr), auth failures, no recipients
  return /550|553|invalid recipient|user unknown|authentication failed|no recipients/i.test(msg) || code.startsWith('EAUTH') || code === 'EENVELOPE';
}
// Notify user on permanent failure (e.g., via socket or admin email)
async function notifyUserOnPermanentFailure(nightoutId, error) {
  const io = getIo();
  io.emit('autoNightoutPermanentFailure', { nightoutId, error });
  // Optionally, send admin email here using another transporter
  console.warn(`Permanent failure for NightoutLog ${nightoutId}: ${error}. User notified.`);
}
// Email Job Processor (single job - Bull handles concurrency)
// This is the "email worker" logic. Bull will run up to 3 concurrent (for 3 "workers")
emailQueue.process('sendEmail', 3, async (job) => { // Concurrency: 3 (simulates 3 workers)
  const { id: nightoutId, date } = job.data;
  const io = getIo();
  // Use passed date for consistency
  const formattedDate = date;
  const sentForDate = date;
  const formattedTime = '12:00 AM';
  const sentAtFormatted = dayjs().tz('Asia/Kolkata').format('YYYY-MM-DD HH:mm:ss');
  try {
    // Fetch NightoutLog
    const row = await NightoutLog.findOne({ where: { id: nightoutId }, raw: true });
    if (!row) throw new Error(`NightoutLog id ${nightoutId} not found`);
    const cvue = row.cvueStudentNumber || '';
    const fatherEmail = row.fatherEmailId ? String(row.fatherEmailId).trim() : null;
    const motherEmail = row.motherEmailId ? String(row.motherEmailId).trim() : null;
    const studentEmail = row.emailId ? String(row.emailId).trim() : null;
    const studentName = row.studentName || null;
    // Priority: father > mother > student (skip nulls)
    let toEmail = fatherEmail || motherEmail || studentEmail;
    let ccEmail = null;
    // If toEmail is a parent, CC student if available
    const primaryIsParent = !!(fatherEmail || motherEmail);
    if (primaryIsParent && studentEmail) {
      ccEmail = studentEmail;
    }
    if (!toEmail) {
      const errMsg = `No email found for CVUE ${cvue} (NightoutLog id ${nightoutId}) (permanent)`;
      // Log failure for no email case
      await createEmailLog({
        nightoutLogId: nightoutId,
        cvue,
        studentName,
        toEmail: null,
        ccEmail: null,
        subject: null,
        body: null,
        success: 0,
        errorMessage: errMsg,
        sentAt: sentAtFormatted,
        sentForDate,
      });
      await sendFailureNotificationToAdmin(nightoutId, errMsg, studentName, cvue, null);
      await notifyUserOnPermanentFailure(nightoutId, errMsg);
      // Fail job permanently without retries
      return job.moveToFailed(new Error(errMsg), 'no recipients - permanent');
    }
    // Build email (as in reference)
    const bodyText = `Dear Parent,\n\nYour ward has not returned to the campus by ${formattedTime} hrs on ${formattedDate}\n\nThis is a system generated email, please do not reply to this email.\n\nFLAME University.\n${formattedTime}${formattedDate}\n`;
    const bodyHtml = `<p>Dear Parent,</p><p>Your ward has not returned to the campus by <strong>${formattedTime}</strong> hrs on <strong>${formattedDate}</strong></p><p>This is a system generated email, please do not reply to this email.</p><p>FLAME University.<br/>${formattedTime}${formattedDate}</p>`;
    const subject = `Student Entry Exit ${sentForDate}`;
    const mailOptions = {
      to: toEmail,
      subject,
      text: bodyText,
      html: bodyHtml,
    };
    if (ccEmail) mailOptions.cc = ccEmail;
    const sendResult = await attemptSendWithRetries(mailOptions);
    if (!sendResult.success) {
      const errorMsg = `${sendResult.error?.message || 'Unknown error'} ${sendResult.isPermanent ? '(permanent)' : ''}`;
      // Log failure
      await createEmailLog({
        nightoutLogId: nightoutId,
        cvue,
        studentName,
        toEmail,
        ccEmail: ccEmail || null,
        subject,
        body: bodyText,
        success: 0,
        errorMessage: errorMsg,
        sentAt: sentAtFormatted,
        sentForDate,
      });
      // If permanent, notify and fail job without retry
      if (sendResult.isPermanent) {
        await sendFailureNotificationToAdmin(nightoutId, sendResult.error.message, studentName, cvue, toEmail);
        await notifyUserOnPermanentFailure(nightoutId, sendResult.error.message);
        return job.moveToFailed(sendResult.error, 'permanent send failure');
      }
      // Transient: throw for Bull retry
      throw sendResult.error;
    }
    // Success: Log (no verify needed with raw)
    await createEmailLog({
      nightoutLogId: nightoutId,
      cvue,
      studentName,
      toEmail,
      ccEmail: ccEmail || null,
      subject,
      body: bodyText,
      success: 1,
      errorMessage: null,
      sentAt: sentAtFormatted,
      sentForDate,
    });
    // Emit progress
    io.emit('nightoutEmailProgress', { id: nightoutId, success: true, sentAt: sentAtFormatted });
    return { id: nightoutId, success: true };
  } catch (err) {
    // Emit progress for error
    io.emit('nightoutEmailProgress', { id: nightoutId, success: false, error: err.message });
    throw err; // Let Bull handle retry/fail
  }
});
// Report Job Processor
emailQueue.process('sendReport', async (job) => {
  const { date } = job.data;
  if (!process.env.ADMIN_EMAIL) {
    console.warn('ADMIN_EMAIL not set, skipping report');
    return;
  }
  try {
    const [successCount, failCount] = await Promise.all([
      EmailLog.count({ where: { sentForDate: date, success: 1 } }),
      EmailLog.count({ where: { sentForDate: date, success: 0 } }),
    ]);
    const failedLogs = await EmailLog.findAll({
      where: { sentForDate: date, success: 0 },
      attributes: ['cvue', 'studentName', 'errorMessage'],
      raw: true,
    });
    let body = `Nightout Email Report for ${date}\n\n`;
    body += `Total Sent Successfully: ${successCount}\n`;
    body += `Total Failures: ${failCount}\n\n`;
    if (failedLogs.length > 0) {
      body += 'Failed Emails:\n';
      failedLogs.forEach(f => {
        body += `- ${f.studentName || 'N/A'} (${f.cvue || 'N/A'}): ${f.errorMessage}\n`;
      });
    } else {
      body += 'No failures.\n';
    }
    body += `\nThis is a system generated report.\nFLAME University.`;
    const adminMailOptions = {
      to: process.env.ADMIN_EMAIL,
      subject: `Auto Nightout Report - ${date}`,
      text: body,
    };
    const { transporter, fromEmail } = await getTransporterForAutoNightoutEmails();
    adminMailOptions.from = fromEmail;
    await transporter.sendMail(adminMailOptions);
    console.log(`Background report sent to ${process.env.ADMIN_EMAIL} for ${date}`);
  } catch (err) {
    console.error('Failed to send report:', err);
  }
});
// Enqueue pending emails function
async function enqueuePending(specificDate = null, isHistorical = false) {
  try {
    let queryStr, replacements = {};
    if (specificDate !== null) {
      queryStr = `
        SELECT nl.id, DATE(nl.createdAt) as logDate
        FROM \`${NightoutLogTable}\` nl
        LEFT JOIN \`${EmailLogTable}\` el ON el.nightout_log_id = nl.id
          AND el.sent_for_date = DATE(nl.createdAt)
          AND el.success = 1
        WHERE DATE(nl.createdAt) = :date
          AND (el.id IS NULL OR el.success = 0)
      `;
      replacements = { date: specificDate };
    } else if (isHistorical) {
      const yesterday = dayjs().tz('Asia/Kolkata').subtract(1, 'day').format('YYYY-MM-DD');
      queryStr = `
        SELECT nl.id, DATE(nl.createdAt) as logDate
        FROM \`${NightoutLogTable}\` nl
        LEFT JOIN \`${EmailLogTable}\` el ON el.nightout_log_id = nl.id
          AND el.sent_for_date = DATE(nl.createdAt)
          AND el.success = 1
        WHERE DATE(nl.createdAt) < :yesterday
          AND (el.id IS NULL OR el.success = 0)
      `;
      replacements = { yesterday };
    } else {
      queryStr = `
        SELECT nl.id, DATE(nl.createdAt) as logDate
        FROM \`${NightoutLogTable}\` nl
        LEFT JOIN \`${EmailLogTable}\` el ON el.nightout_log_id = nl.id
          AND el.sent_for_date = DATE(nl.createdAt)
          AND el.success = 1
        WHERE (el.id IS NULL OR el.success = 0)
      `;
      replacements = {};
    }
    const pendingRes = await sequelize.query(queryStr, {
      replacements,
      type: QueryTypes.SELECT,
    });
    let count = 0;
    for (const r of pendingRes) {
      // Skip if has permanent failure
      const hasPermanentFail = await EmailLog.count({
        where: {
          nightoutLogId: r.id,
          success: 0,
          errorMessage: { [Op.like]: '%(permanent)%' }
        }
      }) > 0;
      if (!hasPermanentFail) {
        await emailQueue.add('sendEmail', { id: r.id, date: r.logDate });
        count++;
      } else {
        console.log(`Skipping permanent fail enqueue for NightoutLog ${r.id}`);
      }
    }
    const target = specificDate || (isHistorical ? 'historical' : 'all');
    console.log(`Enqueued ${count} pending emails for ${target}`);
    return count;
  } catch (err) {
    console.error('enqueuePending error:', err);
    return 0;
  }
}
// Checker Worker Logic (periodic cron - 1 "checker worker")
// Runs every 5 minutes to scan for unlogged successes or retryable failures
cron.schedule('*/5 * * * *', async () => {
  console.log('Running email checker...');
  const io = getIo();
  try {
    const now = dayjs().tz('Asia/Kolkata');
    const checkWindow = now.subtract(30, 'minute').format('YYYY-MM-DD HH:mm:ss');
    // Find potential issues: Recent nightout logs without corresponding email log OR failed logs that are retryable
    const [unloggedRes, failedRes] = await Promise.all([
      // Unlogged (success not confirmed)
      sequelize.query(`
        SELECT nl.id, DATE(nl.createdAt) as logDate
        FROM \`${NightoutLogTable}\` nl
        LEFT JOIN \`${EmailLogTable}\` el ON el.nightout_log_id = nl.id
          AND el.sent_for_date = DATE(nl.createdAt)
          AND el.success = 1
        WHERE nl.createdAt > :checkWindow
          AND el.id IS NULL
      `, {
        replacements: { checkWindow },
        type: QueryTypes.SELECT,
      }),
      // Retryable failures (not permanent)
      sequelize.query(`
        SELECT el.nightout_log_id as id, el.sent_for_date as date, el.error_message as errorMessage
        FROM \`${EmailLogTable}\` el
        WHERE el.sent_at > :checkWindow
          AND el.success = 0
          AND el.error_message NOT LIKE '%(permanent)%'
          AND el.nightout_log_id IS NOT NULL
      `, {
        replacements: { checkWindow },
        type: QueryTypes.SELECT,
      }),
    ]);
    const itemsToRequeue = [
      ...unloggedRes.map(l => ({ id: l.id, date: l.logDate })),
      ...failedRes.map(l => ({ id: l.id, date: l.date })),
    ];
    let requeueCount = 0;
    for (const item of itemsToRequeue) {
      // Skip if has permanent failure
      const hasPermanentFail = await EmailLog.count({
        where: {
          nightoutLogId: item.id,
          success: 0,
          errorMessage: { [Op.like]: '%(permanent)%' }
        }
      }) > 0;
      if (!hasPermanentFail) {
        await emailQueue.add('sendEmail', { id: item.id, date: item.date }, { priority: 1 });
        requeueCount++;
      } else {
        console.log(`Skipping permanent fail requeue for NightoutLog ${item.id}`);
      }
    }
    if (requeueCount > 0) {
      io.emit('checkerRequeued', { count: requeueCount });
      console.log(`Checker requeued ${requeueCount} jobs`);
    } else {
      console.log('Checker: All good');
    }
    // Permanent failures: Notify if any new
    const permanentFailures = await sequelize.query(`
      SELECT el.nightout_log_id, el.error_message as errorMessage
      FROM \`${EmailLogTable}\` el
      WHERE el.sent_at > :checkWindow
        AND el.success = 0
        AND el.error_message LIKE '%(permanent)%'
    `, { replacements: { checkWindow }, type: QueryTypes.SELECT });
    permanentFailures.forEach(f => notifyUserOnPermanentFailure(f.nightout_log_id, f.errorMessage));
  } catch (err) {
    console.error('Checker error:', err);
    io.emit('autoNightoutError', { message: 'Checker failed', error: err.message });
  }
});
// Daily Auto-Trigger Cron (the "boss" scheduler - runs at 00:15 IST = 18:45 UTC)
// Cron: '45 18 * * *' (18:45 UTC = 00:15 IST next day)
cron.schedule('45 18 * * *', async () => {
  console.log('Running daily auto nightout trigger at 00:15 IST...');
  const switchData = await AutoNightoutSwitch.findOne({ where: { id: 1 } });
  if (!switchData || !switchData.status) {
    console.log('AutoNightoutSwitch is OFF, skipping');
    return;
  }
  const io = getIo();
  try {
    const now = dayjs().tz('Asia/Kolkata');
    const nightoutDate = now.subtract(1, 'day').format('YYYY-MM-DD');
    const count = await enqueuePending(nightoutDate);
    const reportDelay = count > 0 ? 3600000 : 0; // 1 hour if any, immediate if none
    await emailQueue.add('sendReport', { date: nightoutDate }, { delay: reportDelay });
    if (count === 0) {
      io.emit('autoNightoutFinished', { count: 0, date: nightoutDate });
    } else {
      io.emit('autoNightoutStarted', { count, date: nightoutDate });
    }
    console.log(`Auto-triggered ${count} jobs for ${nightoutDate}`);
  } catch (err) {
    console.error('Daily trigger error:', err);
    io.emit('autoNightoutError', { message: 'Daily trigger failed', error: err.message });
  }
});
// -------------------- Controller Endpoints (Boss: Read/Write Switch) --------------------
/**
 * GET /api/auto-nightout/switch
 * Returns current switch status
 */
async function getAutoNightoutSwitch(req, res) {
  try {
    const switchData = await AutoNightoutSwitch.findOne({ where: { id: 1 } });
    if (!switchData) {
      // Create if not exists (as per your initial setup)
      await AutoNightoutSwitch.create({ id: 1, description: 'Automatic Nightout', status: 0 });
      return res.json({ id: 1, description: 'Automatic Nightout', status: 0 });
    }
    res.json(switchData);
  } catch (err) {
    console.error('getAutoNightoutSwitch error:', err);
    res.status(500).json({ message: 'Failed to fetch switch', error: err.message });
  }
}
/**
 * POST /api/auto-nightout/switch/toggle
 * Body: { status: 0|1 }
 * Toggles the switch. If ON, the daily cron will handle triggering.
 */
async function toggleAutoNightoutSwitch(req, res) {
  try {
    const { status } = req.body;
    if (typeof status !== 'boolean' && ![0, 1].includes(status)) {
      return res.status(400).json({ message: 'Status must be 0 or 1' });
    }
    const [updated] = await AutoNightoutSwitch.update(
      { status: status ? 1 : 0 },
      { where: { id: 1 } }
    );
    if (updated === 0) {
      // Create if not exists
      await AutoNightoutSwitch.create({ id: 1, description: 'Automatic Nightout', status: status ? 1 : 0 });
    }
    const io = getIo();
    io.emit('autoNightoutSwitchToggled', { status: status ? 1 : 0 });
    // If turned ON, handle enqueuing based on time
    if (status) {
      const now = dayjs().tz('Asia/Kolkata');
      const isAfterTriggerTime = now.hour() > 0 || (now.hour() === 0 && now.minute() >= 15);
      const yesterday = now.subtract(1, 'day').format('YYYY-MM-DD');
      let totalCount = 0;
      // Always enqueue historical pending (older than yesterday)
      console.log('AutoNightoutSwitch turned ON, enqueuing historical pending...');
      const histCount = await enqueuePending(null, true);
      totalCount += histCount;
      let yesterdayCount = 0;
      if (isAfterTriggerTime) {
        console.log('After trigger time, enqueuing yesterday\'s pending immediately...');
        yesterdayCount = await enqueuePending(yesterday);
        totalCount += yesterdayCount;
        if (yesterdayCount > 0) {
          const reportDelay = 3600000;
          await emailQueue.add('sendReport', { date: yesterday }, { delay: reportDelay });
          io.emit('autoNightoutStarted', { count: yesterdayCount, date: yesterday });
        } else {
          io.emit('autoNightoutFinished', { count: 0, date: yesterday });
        }
      }
      if (histCount > 0) {
        console.log(`Caught up ${histCount} historical pending emails`);
      }
      if (totalCount === 0) {
        io.emit('autoNightoutFinished', { count: 0 });
      }
    } else {
      console.log('AutoNightoutSwitch turned OFF');
      // Optionally, pause queue or drain
      // await emailQueue.pause();
    }
    res.json({ message: 'Switch toggled successfully', status: status ? 1 : 0 });
  } catch (err) {
    console.error('toggleAutoNightoutSwitch error:', err);
    res.status(500).json({ message: 'Failed to toggle switch', error: err.message });
  }
}
/**
 * GET /api/auto-nightout/queue/stats
 * Returns queue stats (for monitoring)
 */
async function getQueueStats(req, res) {
  try {
    const stats = await emailQueue.getJobCounts();
    res.json({
      waiting: stats.waiting,
      active: stats.active,
      completed: stats.completed,
      failed: stats.failed,
      delayed: stats.delayed,
    });
  } catch (err) {
    console.error('getQueueStats error:', err);
    res.status(500).json({ message: 'Failed to get stats', error: err.message });
  }
}
// Updated enqueueSendEmails to use Bull (for manual sending, can be used from nightout routes if integrated)
async function enqueueSendEmails(req, res) {
  try {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(i => parseInt(i, 10)).filter(Boolean) : [];
    if (ids.length === 0) return res.status(400).json({ message: 'No ids provided' });
    const io = getIo();
    const jobsAdded = [];
    for (const id of ids) {
      // For manual, assume current date or fetch
      const row = await NightoutLog.findOne({ where: { id }, attributes: ['createdAt'], raw: true });
      const date = row ? dayjs(row.createdAt).tz('Asia/Kolkata').format('YYYY-MM-DD') : dayjs().tz('Asia/Kolkata').format('YYYY-MM-DD');
      const job = await emailQueue.add('sendEmail', { id, date });
      jobsAdded.push(job.id);
    }
    io.emit('nightoutSendQueued', { count: ids.length, jobs: jobsAdded });
    res.json({ message: 'Enqueued', accepted: ids.length, jobs: jobsAdded });
  } catch (err) {
    console.error('enqueueSendEmails error:', err);
    res.status(500).json({ message: 'Failed to enqueue', error: err.message });
  }
}
// Initialize on module load: Trigger immediate if switch ON
(async () => {
  try {
    let switchData = await AutoNightoutSwitch.findOne({ where: { id: 1 } });
    if (!switchData) {
      switchData = await AutoNightoutSwitch.create({ id: 1, description: 'Automatic Nightout', status: 0 });
    }
    if (switchData.status === 1) {
      const now = dayjs().tz('Asia/Kolkata');
      const isAfterTriggerTime = now.hour() > 0 || (now.hour() === 0 && now.minute() >= 15);
      const nightoutDate = now.subtract(1, 'day').format('YYYY-MM-DD');
      const io = getIo();
      let totalCount = 0;
      // Historical
      const histCount = await enqueuePending(null, true);
      totalCount += histCount;
      let count = 0;
      if (isAfterTriggerTime) {
        console.log('Startup after trigger time, triggering yesterday batch...');
        count = await enqueuePending(nightoutDate);
        totalCount += count;
        const reportDelay = count > 0 ? 3600000 : 0;
        await emailQueue.add('sendReport', { date: nightoutDate }, { delay: reportDelay });
        if (count === 0) {
          io.emit('autoNightoutFinished', { count: 0, date: nightoutDate });
        } else {
          io.emit('autoNightoutStarted', { count, date: nightoutDate });
        }
      }
      if (histCount > 0) {
        console.log(`Startup caught up ${histCount} historical pending`);
      }
      if (totalCount === 0) {
        console.log('Startup: no pending to process');
      }
    } else {
      console.log('AutoNightoutSwitch is OFF at startup, no immediate trigger');
    }
  } catch (err) {
    console.error('Startup init error:', err);
  }
})();
// Export (only auto-specific functions + updated enqueue if needed)
module.exports = {
  getAutoNightoutSwitch,
  toggleAutoNightoutSwitch,
  getQueueStats,
  enqueueSendEmails,
  enqueuePending, // Export for cron file if needed
};