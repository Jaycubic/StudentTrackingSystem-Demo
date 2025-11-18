const { getIo } = require('../socket');
const NightoutLog = require('../models/NightoutLog');
const EmailLog = require('../models/EmailLog'); // NEW model to log email attempts
const User = require('../models/User'); // Import User model for refresh token
const { Sequelize, Op, QueryTypes } = require('sequelize');
const sequelize = require('../config/database');
const redis = require('redis');
const dayjs = require('dayjs'); // optional if installed
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
dayjs.extend(utc);
dayjs.extend(timezone);
const nodemailer = require('nodemailer');
const google = require('googleapis'); // For OAuth2 token management
require('dotenv').config();
const XLSX = require('xlsx');

const REDIS_URL = `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || 6379}`;
const REDIS_PASSWORD = process.env.REDIS_PASSWORD || undefined;

// Queue keys
const REDIS_SEND_QUEUE = 'nightout:send_queue';
const SMTP_CONCURRENCY = parseInt(process.env.SMTP_CONCURRENCY || '4', 10); // parallel SMTP sends

// Progress throttle & retry config
const PROGRESS_EMIT_INTERVAL = parseInt(process.env.PROGRESS_EMIT_INTERVAL || '5', 10); // emit progress every N items
const MAX_EMAIL_RETRIES = parseInt(process.env.MAX_EMAIL_RETRIES || '3', 10); // total attempts = 1 + retries
const RETRY_BASE_DELAY_MS = parseInt(process.env.RETRY_BASE_DELAY_MS || '1000', 10); // base backoff in ms

// setup redis client (v4)
const redisClient = redis.createClient({
  url: REDIS_URL,
  password: REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect().catch((e) => {
  console.error('Failed to connect Redis at startup:', e);
});

// Fallback app password transporter (global)
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587', 10);

// Use your new env var names
const EMAIL_USER = process.env.EMAIL_NIGHT;
const EMAIL_PASS = process.env.EMAIL_NIGHT_PASS;

let fallbackTransporter = null;
if (EMAIL_USER && EMAIL_PASS) {
  fallbackTransporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465, // true for 465, false for other ports like 587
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
    console.warn('SMTP fallback transporter verify failed:', err && err.message);
  });
} else {
  console.warn('EMAIL_NIGHT / EMAIL_NIGHT_PASS not set — send-email functionality disabled.');
}

/**
 * Creates a nodemailer transporter using OAuth2 with refresh token for the specified user.
 * Refreshes access token if needed using googleapis.
 * @param {Object} options - { refreshToken, userEmail }
 * @returns {Promise<nodemailer.Transporter>} - OAuth2 transporter or throws if fails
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

    return transporter;
  } catch (err) {
    console.warn('OAuth2 setup failed for', userEmail, ':', err.message);
    throw err; // Will trigger fallback
  }
}

/**
 * Fetches the user with email 'report@flame.edu.in' and creates OAuth2 transporter.
 * Falls back to app password if OAuth fails.
 * @returns {Promise<nodemailer.Transporter>} - Transporter (OAuth or fallback)
 */
async function getTransporterForNightoutEmails() {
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
    return fallbackTransporter;
  }
}

// -------------------- LIST + ENQUEUE + SEND-WORKER --------------------

/**
 * GET /api/nightout/logs
 * Query params: page, limit, q, batch, gender
 * Returns: { data: [...], total, page, totalPages }
 */
async function getNightoutLogs(req, res) {
  try {
    const page = parseInt(req.query.page || '1', 10);
    const limit = Math.min(parseInt(req.query.limit || '100', 10), 1000);
    const offset = (page - 1) * limit;
    const q = (req.query.q || '').trim();
    const batchFilter = (req.query.batch || '').trim();
    const rcFilter = (req.query.rc || '').trim();
    const emailStatus = (req.query.emailStatus || '').trim().toLowerCase();

    // Build WHERE and replacements safely
    const whereParts = ['1=1'];
    const replacements = {};

    if (q) {
      // search on multiple columns (string match)
      whereParts.push(
        `(
          \`Student Name\` LIKE :q
          OR \`CVUE Student Number\` LIKE :q
          OR \`Batch\` LIKE :q
          OR \`Email ID\` LIKE :q
        )`
      );
      replacements.q = `%${q}%`;
    }
    if (batchFilter) {
      whereParts.push('`Batch` = :batch');
      replacements.batch = batchFilter;
    }
    if (rcFilter) {
      whereParts.push('`RC Name` LIKE :rc');
      replacements.rc = `%${rcFilter}%`;
    }

    const targetDate = dayjs().tz('Asia/Kolkata').subtract(1, 'day').format('YYYY-MM-DD');
    replacements.targetDate = targetDate;

    const joinSQL = `
      LEFT JOIN \`email_logs\` AS el ON el.\`nightout_log_id\` = \`NightoutLogs\`.\`id\`
      AND el.\`sent_for_date\` = :targetDate
      AND el.\`sent_at\` = (
        SELECT MAX(\`sent_at\`) FROM \`email_logs\` AS sub_el
        WHERE sub_el.\`nightout_log_id\` = \`NightoutLogs\`.\`id\` AND sub_el.\`sent_for_date\` = :targetDate
      )
    `;

    if (emailStatus === 'success') {
      whereParts.push('el.`success` = 1');
    } else if (emailStatus === 'failed') {
      whereParts.push('el.`success` = 0');
    } else if (emailStatus === 'notsent') {
      whereParts.push('el.`success` IS NULL');
    }

    const whereSQL = whereParts.join(' AND ');

    // Count
    const countSQL = `SELECT COUNT(DISTINCT \`NightoutLogs\`.\`id\`) AS cnt FROM \`NightoutLogs\` ${joinSQL} WHERE ${whereSQL}`;
    const countRes = await sequelize.query(countSQL, { replacements, type: QueryTypes.SELECT });
    const total = parseInt(countRes[0] && countRes[0].cnt ? countRes[0].cnt : 0, 10);

    // Select rows (alias columns to consistent camelCase / keys)
    // NOTE: alias identifiers are backticked to avoid SQL parser issues.
    const selectSQL = `
      SELECT
        \`NightoutLogs\`.\`id\` AS \`id\`,
        \`CVUE Student Number\` AS \`cvue\`,
        \`Student Name\` AS \`studentName\`,
        \`Batch\` AS \`batch\`,
        \`Gender\` AS \`gender\`,
        \`Email ID\` AS \`emailId\`,
        \`RC Name\` AS \`rcName\`,
        \`IN-OUT\` AS \`inOut\`,
        \`Device Name\` AS \`deviceName\`,
        \`DeviceId\` AS \`deviceId\`,
        \`Last Punch Date\` AS \`lastPunchDate\`,
        \`Father Email ID\` AS \`fatherEmailId\`,
        \`Mother Email ID\` AS \`motherEmailId\`,
        \`NightoutLogs\`.\`createdAt\` AS \`createdAt\`,
        el.\`success\` AS \`emailSuccess\`,
        el.\`sent_at\` AS \`emailSentAt\`
      FROM \`NightoutLogs\`
      ${joinSQL}
      WHERE ${whereSQL}
      ORDER BY \`NightoutLogs\`.\`createdAt\` DESC
      LIMIT :limit OFFSET :offset
    `;
    const rows = await sequelize.query(selectSQL, {
      replacements: Object.assign({}, replacements, { limit: Number(limit), offset: Number(offset) }),
      type: QueryTypes.SELECT
    });

    // Normalize date fields (so front-end can display nicely) — keep ISO strings
    const normalized = rows.map(r => {
      return {
        id: r.id,
        cvue: r.cvue,
        studentName: r.studentName,
        batch: r.batch,
        gender: r.gender,
        emailId: r.emailId,
        rcName: r.rcName,
        inOut: r.inOut,
        deviceName: r.deviceName,
        deviceId: r.deviceId,
        lastPunchDate: r.lastPunchDate ? (new Date(r.lastPunchDate)).toISOString() : null,
        fatherEmailId: r.fatherEmailId,
        motherEmailId: r.motherEmailId,
        createdAt: r.createdAt ? (new Date(r.createdAt)).toISOString() : null,
        emailSuccess: r.emailSuccess,
        emailSentAt: r.emailSentAt ? (new Date(r.emailSentAt)).toISOString() : null
      };
    });

    const io = getIo();
    try {
      io.emit('nightoutLogsUpdated', {
        data: normalized,
        total,
        page,
        totalPages: Math.max(1, Math.ceil(total / limit))
      });
    } catch (e) {
      // ignore socket errors
    }

    return res.json({
      data: normalized,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit))
    });
  } catch (err) {
    console.error('getNightoutLogs error:', err);
    return res.status(500).json({ message: 'Failed to fetch logs', error: String(err) });
  }
}

/**
 * Helper: attempt send with retries (in-process).
 * - mailOptions: nodemailer mail options
 * - transporter: the transporter to use (OAuth or fallback)
 * - maxRetries: number (default MAX_EMAIL_RETRIES)
 * - baseDelayMs: base delay for exponential backoff
 *
 * Returns: { success: true, info } or { success: false, error }
 */
async function attemptSendWithRetries(mailOptions, transporter, maxRetries = MAX_EMAIL_RETRIES, baseDelayMs = RETRY_BASE_DELAY_MS) {
  let attempt = 0;
  let lastErr = null;
  while (attempt <= maxRetries) {
    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, info, attempts: attempt + 1 };
    } catch (err) {
      lastErr = err;
      attempt++;
      if (attempt > maxRetries) break;
      // exponential backoff
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  return { success: false, error: lastErr, attempts: attempt };
}

async function processEmailJobs(parsed, io, isFromWorker = false) {
  const total = parsed.length;
  if (total === 0) return [];

  io.emit('nightoutEmailBatchStart', { total });

  // Get transporter once per batch for efficiency
  let transporter;
  try {
    transporter = await getTransporterForNightoutEmails();
  } catch (transErr) {
    console.warn('Failed to create OAuth transporter for batch, using fallback:', transErr.message);
    if (!fallbackTransporter) {
      const errMsg = 'No transporter available (OAuth failed and no fallback configured)';
      io.emit('nightoutEmailBatchFinished', { results: parsed.map(p => ({ id: p.id, success: false, error: errMsg })) });
      return parsed.map(p => ({ id: p.id, success: false, error: errMsg }));
    }
    transporter = fallbackTransporter;
  }

  const promises = parsed.map(async (jobObj, index) => {
    const jobIndex = index + 1;
    let nightoutIdForProgress = jobObj && jobObj.id;

    // Compute IST times up-front (use previous day as sentForDate)
    const now = dayjs().tz('Asia/Kolkata');
    const formattedDate = now.format('YYYY-MM-DD');
    const prevDate = now.subtract(1, 'day').format('YYYY-MM-DD');
    const formattedTime = '12:00 AM';
    const sentAtFormatted = now.format('YYYY-MM-DD HH:mm:ss');

    try {
      // fetch the NightoutLog row
      const id = parseInt(jobObj.id, 10);
      if (!id) throw new Error('Invalid id in job');

      const row = await NightoutLog.findOne({ where: { id }, raw: true });
      if (!row) throw new Error(`NightoutLog id ${id} not found`);

      // determine CVUE
      const cvue = row.cvueStudentNumber || '';

      // fetch emails directly from NightoutLog
      const fatherEmail = row.fatherEmailId || null;
      const motherEmail = row.motherEmailId || null;
      const studentEmail = (row.emailId && String(row.emailId).trim()) ? String(row.emailId).trim() : null;
      const studentName = row.studentName || null;

      // pick parent priority: father -> mother
      const parentEmail = (fatherEmail && String(fatherEmail).trim()) ? String(fatherEmail).trim() :
                          (motherEmail && String(motherEmail).trim()) ? String(motherEmail).trim() : null;

      let toEmail;
      let ccEmail = null;
      if (parentEmail) {
        toEmail = parentEmail;
        if (studentEmail) {
          ccEmail = studentEmail;
        }
      } else if (studentEmail) {
        toEmail = studentEmail;
      } else {
        const errMsg = `No parent or student email found for CVUE ${cvue} (NightoutLog id ${id})`;
        // emit frontend progress/error immediately
        try { io.emit('nightoutEmailProgress', { id, index: jobIndex, total, success: false, error: errMsg, emailSuccess: 0, emailSentAt: null }); } catch (e) {}
        // persist failed EmailLog (IST)
        try {
          await EmailLog.create({
            nightoutLogId: id,
            cvue: cvue || null,
            studentName: studentName || null,
            toEmail: null,
            ccEmail: null,
            subject: null,
            body: null,
            success: 0,
            errorMessage: errMsg,
            sentAt: sentAtFormatted,
            sentForDate: prevDate
          });
        } catch (e) {
          console.warn('Failed to write EmailLog for missing emails:', e);
        }
        return { id, success: false, error: errMsg };
      }

      // Build email body exactly as requested
      const bodyText = `Dear Parent,\n\nYour ward has not returned to the campus by ${formattedTime} hrs on ${formattedDate}\n\nThis is a system generated email, please do not reply to this email.\n\nFLAME University.\n${formattedTime}${formattedDate}\n`;
      const bodyHtml = `<p>Dear Parent,</p>
<p>Your ward has not returned to the campus by <strong>${formattedTime}</strong> hrs on <strong>${formattedDate}</strong></p>
<p>This is a system generated email, please do not reply to this email.</p>
<p>FLAME University.<br/>${formattedTime}${formattedDate}</p>`;

      const subject = `Student Entry Exit ${prevDate}`;

      const mailOptions = {
        from: EMAIL_USER,
        to: toEmail,
        subject,
        text: bodyText,
        html: bodyHtml,
      };

      if (ccEmail) {
        mailOptions.cc = ccEmail;
      }

      // attempt send with retries (in-process)
      const sendResult = await attemptSendWithRetries(mailOptions, transporter, MAX_EMAIL_RETRIES, RETRY_BASE_DELAY_MS);

      if (!sendResult.success) {
        // log failed EmailLog (IST)
        try {
          await EmailLog.create({
            nightoutLogId: id,
            cvue: cvue || null,
            studentName: studentName || null,
            toEmail: toEmail,
            ccEmail: ccEmail || null,
            subject,
            body: bodyText,
            success: 0,
            errorMessage: String(sendResult.error || 'Unknown send error'),
            sentAt: sentAtFormatted,
            sentForDate: prevDate
          });
        } catch (e) {
          console.warn('Failed to write EmailLog after send failure:', e);
        }
        // emit progress immediately for failures
        try { io.emit('nightoutEmailProgress', { id, index: jobIndex, total, success: false, error: String(sendResult.error), emailSuccess: 0, emailSentAt: sentAtFormatted }); } catch (e) {}
        return { id, success: false, error: String(sendResult.error) };
      }

      // log success to EmailLog (IST)
      try {
        await EmailLog.create({
          nightoutLogId: id,
          cvue: cvue || null,
          studentName: studentName || null,
          toEmail: toEmail,
          ccEmail: ccEmail || null,
          subject,
          body: bodyText,
          success: 1,
          errorMessage: null,
          sentAt: sentAtFormatted,
          sentForDate: prevDate
        });
      } catch (e) {
        console.warn('Failed to write EmailLog after successful send:', e);
      }

      // emit progress (throttled): immediate for final item or every N items
      try {
        if (jobIndex === total || (jobIndex % PROGRESS_EMIT_INTERVAL) === 0) {
          io.emit('nightoutEmailProgress', { id, index: jobIndex, total, success: true, emailSuccess: 1, emailSentAt: sentAtFormatted });
        } else {
          // Optionally still emit very sparse success updates (no-op if you prefer)
          // do nothing (throttled)
        }
      } catch (e) {
        // ignore socket errors
      }

      return { id, success: true, error: null, info: sendResult.info };
    } catch (err) {
      try { io.emit('nightoutEmailProgress', { id: nightoutIdForProgress, index: jobIndex, total, success: false, error: String(err), emailSuccess: 0, emailSentAt: null }); } catch (e) {}
      // log generic failure (IST)
      try {
        await EmailLog.create({
          nightoutLogId: nightoutIdForProgress || null,
          cvue: null,
          studentName: null,
          toEmail: null,
          ccEmail: null,
          subject: null,
          body: null,
          success: 0,
          errorMessage: String(err),
          sentAt: sentAtFormatted,
          sentForDate: prevDate
        });
      } catch (e) {
        // ignore
      }
      return { id: nightoutIdForProgress, success: false, error: String(err) };
    }
  });

  const results = await Promise.all(promises);

  // emit batch finished
  try { io.emit('nightoutEmailBatchFinished', { results }); } catch (e) {}

  if (isFromWorker) {
    // small delay to avoid hammering SMTP
    await new Promise(resolve => setTimeout(resolve, 150));
  }

  return results;
}

/**
 * POST /api/nightout/send-emails
 * body: { ids: [1,2,3,...] }
 * Enqueues jobs in Redis list and returns accepted count.
 */
async function enqueueSendEmails(req, res) {
  try {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(i => parseInt(i, 10)).filter(Boolean) : [];
    if (!ids || ids.length === 0) return res.status(400).json({ message: 'No ids provided' });

    const io = getIo();

    if (ids.length <= 3) {
      // Send directly
      const parsedJobs = ids.map(id => ({ id, enqueuedAt: Date.now() }));
      processEmailJobs(parsedJobs, io, false);
      return res.json({ message: 'Sending directly', accepted: ids.length });
    } else {
      // enqueue each id as JSON job
      for (const id of ids) {
        const job = JSON.stringify({ id, enqueuedAt: Date.now() });
        await redisClient.lPush(REDIS_SEND_QUEUE, job);
      }

      // notify UI
      io.emit('nightoutSendQueued', { count: ids.length });

      return res.json({ message: 'Enqueued', accepted: ids.length });
    }
  } catch (err) {
    console.error('enqueueSendEmails error:', err);
    return res.status(500).json({ message: 'Failed to enqueue', error: String(err) });
  }
}

/**
 * GET /api/nightout/email-logs-export
 * Exports email logs for the previous day (sentForDate) as Excel.
 * If no logs, returns JSON error.
 */
async function exportEmailLogs(req, res) {
  try {
    const now = dayjs().tz('Asia/Kolkata');
    const prevDate = now.subtract(1, 'day').format('YYYY-MM-DD');

    const logs = await EmailLog.findAll({
      where: { sentForDate: prevDate },
      order: [['sentAt', 'DESC']],
      raw: true
    });

    if (logs.length === 0) {
      return res.status(404).json({ message: 'No email have been sent yet for current NightoutProcess' });
    }

    // Create Excel worksheet from logs
    const ws = XLSX.utils.json_to_sheet(logs);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'EmailLogs');

    // Generate buffer
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    // Set headers for download
    res.setHeader('Content-Disposition', `attachment; filename="email_logs_${prevDate}.xlsx"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

    return res.send(buf);
  } catch (err) {
    console.error('exportEmailLogs error:', err);
    return res.status(500).json({ message: 'Failed to export logs', error: String(err) });
  }
}

// Email worker (keeps your existing behavior) but modified to send to parent and cc student, log EmailLog
let emailWorkerRunning = false;
async function startEmailWorker() {
  if (emailWorkerRunning) return;
  emailWorkerRunning = true;
  console.log('Starting Nightout email worker (SMTP concurrency', SMTP_CONCURRENCY, ')');

  while (true) {
    try {
      // Wait for at least one job (blocking pop) with 10s timeout
      const br = await redisClient.brPop(REDIS_SEND_QUEUE, 10);
      if (!br) {
        // no job this iteration; loop back and wait again
        continue;
      }

      // br = [key, value]
      const jobs = [];
      const firstJob = br[1];
      jobs.push(firstJob);

      // attempt non-blocking additional lPop to fill up to concurrency
      for (let i = 1; i < SMTP_CONCURRENCY; i++) {
        const next = await redisClient.lPop(REDIS_SEND_QUEUE);
        if (!next) break;
        jobs.push(next);
      }

      // parse jobs into objects
      const parsed = jobs.map(j => {
        try { return JSON.parse(j); } catch (e) { return null; }
      }).filter(Boolean);

      const io = getIo();
      await processEmailJobs(parsed, io, true);
    } catch (err) {
      console.error('Email worker loop error:', err);
      // wait a bit on failure
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  } // end while
}

// start email worker in background
startEmailWorker().catch((e) => {
  console.error('Failed to start email worker:', e);
});

// Express handlers export
module.exports = {
  getNightoutLogs,
  enqueueSendEmails,
  exportEmailLogs
};