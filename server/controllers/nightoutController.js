// controllers/nightoutController.js
const { getIo } = require('../socket');
const NightoutReport = require('../models/NightoutReport');
const StudentData = require('../models/StudentData');
const NightoutLog = require('../models/NightoutLog');
const EmailLog = require('../models/EmailLog'); // NEW model to log email attempts
const { Sequelize, Op, QueryTypes } = require('sequelize');
const sequelize = require('../config/database');
const redis = require('redis');
const dayjs = require('dayjs'); // optional if installed
const nodemailer = require('nodemailer');
require('dotenv').config();

const REDIS_URL = `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || 6379}`;
const REDIS_PASSWORD = process.env.REDIS_PASSWORD || undefined;

const REDIS_REPORTS_KEY = 'nightout:reports';
const REDIS_PROCESSED_SET = 'nightout:processed';
const REPORTS_TTL = 300; // seconds

// Queue keys
const REDIS_SEND_QUEUE = 'nightout:send_queue';
const SMTP_CONCURRENCY = parseInt(process.env.SMTP_CONCURRENCY || '4', 10); // parallel SMTP sends

// setup redis client (v4)
const redisClient = redis.createClient({
  url: REDIS_URL,
  password: REDIS_PASSWORD || undefined,
});
redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect().catch((e) => {
  console.error('Failed to connect Redis at startup:', e);
});

// nodemailer transporter
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587', 10);

// Use your new env var names
const EMAIL_USER = process.env.EMAIL_NIGHT;
const EMAIL_PASS = process.env.EMAIL_NIGHT_PASS;

let transporter = null;
if (EMAIL_USER && EMAIL_PASS) {
  transporter = nodemailer.createTransport({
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

  transporter.verify().then(() => {
    if (process.env.DEBUG === '1') console.log('SMTP transporter verified');
  }).catch((err) => {
    console.warn('SMTP transporter verify failed:', err && err.message);
  });
} else {
  console.warn('EMAIL_NIGHT / EMAIL_NIGHT_PASS not set — send-email functionality disabled.');
}

// -------------------- helpers --------------------

function parseDateText(s) {
  if (!s) return null;
  s = String(s).trim();
  const dmMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?:\s*([ap]m))?)?$/i);
  if (dmMatch) {
    try {
      let d = parseInt(dmMatch[1], 10);
      let m = parseInt(dmMatch[2], 10) - 1;
      let y = parseInt(dmMatch[3], 10);
      let hr = 0, min = 0;
      if (dmMatch[4]) {
        hr = parseInt(dmMatch[4], 10);
        min = parseInt(dmMatch[5] || '0', 10);
        const ampm = (dmMatch[6] || '').toLowerCase();
        if (ampm === 'pm' && hr < 12) hr += 12;
        if (ampm === 'am' && hr === 12) hr = 0;
      }
      return new Date(y, m, d, hr, min, 0, 0);
    } catch (e) {
      return null;
    }
  }
  const iso = new Date(s);
  if (!Number.isNaN(iso.getTime())) return iso;
  try {
    if (dayjs && typeof dayjs === 'function') {
      const dj = dayjs(s);
      if (dj.isValid()) return dj.toDate();
    }
  } catch (e) {}
  return null;
}

function processedKeyForReport(row) {
  const caseNo = row.caseNumber || row['Case Number'] || null;
  if (caseNo && String(caseNo).trim() !== '') return `case:${String(caseNo).trim()}`;
  const cvue = row.cvueStudentNumber || row['CVUE Student Number'] || '';
  const rdate = row.returnDate || row['Return Date'] || '';
  return `cvue:${String(cvue)}|rd:${String(rdate)}`;
}

async function loadNightoutReports() {
  try {
    const cached = await redisClient.get(REDIS_REPORTS_KEY);
    if (cached) {
      if (process.env.DEBUG === '1') console.log('Loaded nightout_report rows from Redis cache');
      return JSON.parse(cached);
    }
    const rows = await NightoutReport.findAll({
      attributes: ['caseNumber', 'studentBatch', 'contactName', 'contactEmail', 'cvueStudentNumber', 'departureDate', 'returnDate', 'purposeOfTheVisit', 'rcEmail', 'dateTimeOpened'],
      raw: true
    });
    await redisClient.setEx(REDIS_REPORTS_KEY, REPORTS_TTL, JSON.stringify(rows));
    return rows;
  } catch (e) {
    console.error('Error loading nightout reports:', e);
    try {
      return await NightoutReport.findAll({
        attributes: ['caseNumber', 'studentBatch', 'contactName', 'contactEmail', 'cvueStudentNumber', 'departureDate', 'returnDate', 'purposeOfTheVisit', 'rcEmail', 'dateTimeOpened'],
        raw: true
      });
    } catch (err) {
      console.error('Fallback DB read failed:', err);
      throw err;
    }
  }
}

// processNightoutReportsInternal & wrapper (kept as you supplied)
async function processNightoutReportsInternal() {
  const summary = { processed: 0, inserted: 0, skipped: 0, duplicates: 0, errors: [] };
  const rows = await loadNightoutReports();
  if (!Array.isArray(rows) || rows.length === 0) {
    return { message: 'No rows found in nightout_report', summary };
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

  for (const r of rows) {
    try {
      const row = {
        caseNumber: r.caseNumber || r['Case Number'] || null,
        studentBatch: r.studentBatch || r['Student Batch'] || r.Batch || null,
        contactName: r.contactName || r['Contact Name'] || null,
        contactEmail: r.contactEmail || r['Contact: Email'] || null,
        cvueStudentNumber: r.cvueStudentNumber || r['CVUE Student Number'] || r['Student Cvue No.'] || null,
        departureDate: r.departureDate || r['Departure Date'] || null,
        returnDate: r.returnDate || r['Return Date'] || null,
        purposeOfTheVisit: r.purposeOfTheVisit || r['Purpose Of The Visit'] || null,
        rcEmail: r.rcEmail || r['RC Email'] || null,
        dateTimeOpened: r.dateTimeOpened || r['Date/Time Opened'] || null
      };

      const retDateObj = parseDateText(row.returnDate);
      if (!retDateObj) { summary.skipped++; continue; }
      if (retDateObj.getTime() >= todayStart.getTime()) { continue; } // not past due

      summary.processed++;
      const pkey = processedKeyForReport(row);

      // dedupe check in redis set
      let member = false;
      try {
        member = (typeof redisClient.sIsMember === 'function') ?
          await redisClient.sIsMember(REDIS_PROCESSED_SET, pkey) :
          (await redisClient.sMembers(REDIS_PROCESSED_SET)).includes(pkey);
      } catch (e) {
        try {
          const members = await redisClient.sMembers(REDIS_PROCESSED_SET);
          member = members.includes(pkey);
        } catch (err) {
          console.warn('Redis processed set read failed, continuing without dedupe set check:', err);
          member = false;
        }
      }

      if (member) { summary.duplicates++; continue; }

      const cvue = row.cvueStudentNumber;
      if (!cvue) { summary.errors.push(`Missing CVUE for case ${row.caseNumber || '(no-case)'}`); continue; }

      const student = await StudentData.findOne({ where: { StudentCvueNo: cvue }, raw: true });
      if (!student) {
        summary.errors.push(`No studentdata row found for CVUE ${cvue} (case ${row.caseNumber})`);
        await redisClient.sAdd(REDIS_PROCESSED_SET, pkey);
        continue;
      }

      const inoutVal = student.INOUT || student['IN-OUT'] || (student.INOUT === undefined ? null : student.INOUT);
      const normalized = (typeof inoutVal === 'string') ? inoutVal.trim().toUpperCase() : (inoutVal || '');
      if (!(normalized === 'OUT' || normalized === 'NO PUNCH')) {
        await redisClient.sAdd(REDIS_PROCESSED_SET, pkey);
        continue;
      }

      const payload = {
        cvueStudentNumber: cvue,
        departureDate: row.departureDate || null,
        returnDate: row.returnDate || null,
        purposeOfTheVisit: row.purposeOfTheVisit || null,
        rcEmail: row.rcEmail || null,
        dateTimeOpened: row.dateTimeOpened || null,
        batch: student.Batch || row.studentBatch || null,
        studentName: student.StudentName || row.contactName || null,
        gender: student.Gender || null,
        emailId: student.EmailID || student['Email ID'] || null,
        inOut: inoutVal || normalized,
        deviceName: student.DeviceName || student['Device Name'] || null,
        deviceId: student.DeviceId || student['DeviceId'] || null,
        lastPunchDate: student.LastPunchDate || student['Last Punch Date'] || null,
      };

      // dedupe by checking NightoutLog (try Date/Time Opened first, fallback to Return Date)
      let exists = null;
      try {
        exists = await NightoutLog.findOne({
          where: {
            [Op.and]: [
              sequelize.where(sequelize.col('CVUE Student Number'), cvue),
              sequelize.where(sequelize.col('Date/Time Opened'), String(payload.dateTimeOpened || ''))
            ]
          },
          raw: true
        });
      } catch (e) {
        try {
          exists = await NightoutLog.findOne({
            where: {
              [Op.and]: [
                sequelize.where(sequelize.col('CVUE Student Number'), cvue),
                sequelize.where(sequelize.col('Return Date'), String(payload.returnDate || ''))
              ]
            },
            raw: true
          });
        } catch (err) {
          exists = null;
        }
      }

      if (exists) { summary.duplicates++; await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); continue; }

      let created = null;
      try {
        await sequelize.transaction(async (tx) => {
          created = await NightoutLog.create(payload, { transaction: tx });
        });
      } catch (e) {
        summary.errors.push(`DB insert failed for CVUE ${cvue}: ${e.message || e}`);
        continue;
      }

      try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch (e) { console.warn('Failed to add processed marker to Redis:', e); }

      try {
        const io = getIo();
        io.emit('nightoutFlagged', { cvue: cvue, row: created });
      } catch (e) { console.warn('Failed to emit socket event:', e); }

      summary.inserted++;
    } catch (errRow) {
      console.error('Error processing single nightout row:', errRow);
      summary.errors.push(String(errRow));
    }
  }

  return { message: `Processed ${summary.processed} rows`, summary };
}

// Express handler wrapper
async function processNightoutReportsHandler(req, res) {
  try {
    const result = await processNightoutReportsInternal();
    return res.json(result);
  } catch (err) {
    console.error('processNightoutReports failed:', err);
    return res.status(500).json({ message: 'Processing failed', error: String(err) });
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
    const genderFilter = (req.query.gender || '').trim();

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
    if (genderFilter) {
      whereParts.push('`Gender` = :gender');
      replacements.gender = genderFilter;
    }

    const whereSQL = whereParts.join(' AND ');

    // Count
    const countSQL = `SELECT COUNT(*) AS cnt FROM \`NightoutLogs\` WHERE ${whereSQL}`;
    const countRes = await sequelize.query(countSQL, { replacements, type: QueryTypes.SELECT });
    const total = parseInt(countRes[0] && countRes[0].cnt ? countRes[0].cnt : 0, 10);

    // Select rows (alias columns to consistent camelCase / keys)
    // NOTE: alias identifiers are backticked to avoid SQL parser issues.
    const selectSQL = `
      SELECT
        \`id\` AS \`id\`,
        \`CVUE Student Number\` AS \`cvue\`,
        \`Student Name\` AS \`studentName\`,
        \`Batch\` AS \`batch\`,
        \`Gender\` AS \`gender\`,
        \`Email ID\` AS \`emailId\`,
        \`Return Date\` AS \`returnDate\`,
        \`Departure Date\` AS \`departureDate\`,
        \`Purpose Of The Visit\` AS \`purposeOfTheVisit\`,
        \`RC Email\` AS \`rcEmail\`,
        \`Date/Time Opened\` AS \`dateTimeOpened\`,
        \`IN-OUT\` AS \`inOut\`,
        \`Device Name\` AS \`deviceName\`,
        \`DeviceId\` AS \`deviceId\`,
        \`Last Punch Date\` AS \`lastPunchDate\`,
        \`createdAt\` AS \`createdAt\`
      FROM \`NightoutLogs\`
      WHERE ${whereSQL}
      ORDER BY \`createdAt\` DESC
      LIMIT :limit OFFSET :offset
    `;
    const rows = await sequelize.query(selectSQL, {
      replacements: Object.assign({}, replacements, { limit: Number(limit), offset: Number(offset) }),
      type: QueryTypes.SELECT
    });

    // Normalize date fields (so front-end can display nicely) — keep ISO strings
    const normalized = rows.map(r => ({
      id: r.id,
      cvue: r.cvue,
      studentName: r.studentName,
      batch: r.batch,
      gender: r.gender,
      emailId: r.emailId,
      returnDate: r.returnDate,
      departureDate: r.departureDate,
      purposeOfTheVisit: r.purposeOfTheVisit,
      rcEmail: r.rcEmail,
      dateTimeOpened: r.dateTimeOpened,
      inOut: r.inOut,
      deviceName: r.deviceName,
      deviceId: r.deviceId,
      lastPunchDate: r.lastPunchDate ? (new Date(r.lastPunchDate)).toISOString() : null,
      createdAt: r.createdAt ? (new Date(r.createdAt)).toISOString() : null
    }));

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
 * POST /api/nightout/send-emails
 * body: { ids: [1,2,3,...] }
 * Enqueues jobs in Redis list and returns accepted count.
 */
async function enqueueSendEmails(req, res) {
  try {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(i => parseInt(i, 10)).filter(Boolean) : [];
    if (!ids || ids.length === 0) return res.status(400).json({ message: 'No ids provided' });

    // enqueue each id as JSON job
    for (const id of ids) {
      const job = JSON.stringify({ id, enqueuedAt: Date.now() });
      await redisClient.lPush(REDIS_SEND_QUEUE, job);
    }

    // notify UI
    const io = getIo();
    io.emit('nightoutSendQueued', { count: ids.length });

    return res.json({ message: 'Enqueued', accepted: ids.length });
  } catch (err) {
    console.error('enqueueSendEmails error:', err);
    return res.status(500).json({ message: 'Failed to enqueue', error: String(err) });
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

      const total = parsed.length;
      if (total === 0) continue;

      // emit start event
      const io = getIo();
      io.emit('nightoutEmailBatchStart', { total });

      // send in parallel
      const promises = parsed.map(async (jobObj, index) => {
        const jobIndex = index + 1;
        let nightoutIdForProgress = jobObj && jobObj.id;
        try {
          // fetch the NightoutLog row
          const id = parseInt(jobObj.id, 10);
          if (!id) throw new Error('Invalid id in job');

          const row = await NightoutLog.findOne({ where: { id }, raw: true });
          if (!row) throw new Error(`NightoutLog id ${id} not found`);

          // determine CVUE
          const cvue = row['CVUE Student Number'] || row.cvueStudentNumber || row.cvue || '';

          // fetch student data to pick parent emails and student email
          const student = await StudentData.findOne({ where: { StudentCvueNo: cvue }, raw: true });

          const fatherEmail = student && (student.FatherEmailID || student['Father Email ID'] || null);
          const motherEmail = student && (student.MotherEmailID || student['Mother Email ID'] || null);
          const studentEmail = student && (student.EmailID || student['Email ID'] || null);

          // pick parent priority: father -> mother
          const parentEmail = (fatherEmail && String(fatherEmail).trim()) ? String(fatherEmail).trim() :
                              (motherEmail && String(motherEmail).trim()) ? String(motherEmail).trim() : null;

          if (!parentEmail) {
            const errMsg = `No parent email (father/mother) found for CVUE ${cvue} (NightoutLog id ${id})`;
            // emit frontend progress/error
            try { io.emit('nightoutEmailProgress', { id, index: jobIndex, total, success: false, error: errMsg }); } catch (e) {}
            // persist failed EmailLog
            try {
              await EmailLog.create({
                nightoutLogId: id,
                cvue: cvue || null,
                studentName: row['Student Name'] || row.studentName || null,
                toEmail: null,
                ccEmail: studentEmail || null,
                subject: null,
                body: null,
                success: 0,
                errorMessage: errMsg,
                sentAt: new Date()
              });
            } catch (e) {
              console.warn('Failed to write EmailLog for missing parent email:', e);
            }
            return { id, success: false, error: errMsg };
          }

          // Format return date/time for the template
          const rawReturn = row['Return Date'] || row.returnDate || row['ReturnDate'] || null;
          let formattedTime = '';
          let formattedDate = '';
          try {
            const parsedRet = parseDateText(rawReturn) || (dayjs(rawReturn).isValid() ? dayjs(rawReturn).toDate() : null);
            if (parsedRet) {
              // '12:00 AM' and 'YYYY-MM-DD'
              const dj = dayjs(parsedRet);
              formattedTime = dj.format('hh:mm A');
              formattedDate = dj.format('YYYY-MM-DD');
            } else {
              // fallback to current timestamp formatting
              const dj = dayjs();
              formattedTime = dj.format('hh:mm A');
              formattedDate = dj.format('YYYY-MM-DD');
            }
          } catch (e) {
            const dj = dayjs();
            formattedTime = dj.format('hh:mm A');
            formattedDate = dj.format('YYYY-MM-DD');
          }

          // Build email body exactly as requested
          const bodyText = `Dear Parent,\n\nYour ward has not returned to the campus by ${formattedTime} hrs on ${formattedDate}\n\nThis is a system generated email, please do not reply to this email.\n\nFLAME University.\n${formattedTime}${formattedDate}\n`;
          const bodyHtml = `<p>Dear Parent,</p>
<p>Your ward has not returned to the campus by <strong>${formattedTime}</strong> hrs on <strong>${formattedDate}</strong></p>
<p>This is a system generated email, please do not reply to this email.</p>
<p>FLAME University.<br/>${formattedTime}${formattedDate}</p>`;

          if (!transporter) throw new Error('SMTP transporter not configured (EMAIL_NIGHT/EMAIL_NIGHT_PASS missing)');

          const subject = `Night-out Alert: ${row['Student Name'] || row.studentName || 'Student'} (${cvue})`;

          const mailOptions = {
            from: EMAIL_USER,
            to: parentEmail,
            subject,
            text: bodyText,
            html: bodyHtml,
          };

          if (studentEmail) {
            mailOptions.cc = studentEmail;
          }

          // attempt send
          let info;
          try {
            info = await transporter.sendMail(mailOptions);
          } catch (sendErr) {
            // log failed EmailLog
            try {
              await EmailLog.create({
                nightoutLogId: id,
                cvue: cvue || null,
                studentName: row['Student Name'] || row.studentName || null,
                toEmail: parentEmail,
                ccEmail: studentEmail || null,
                subject,
                body: bodyText,
                success: 0,
                errorMessage: String(sendErr),
                sentAt: new Date()
              });
            } catch (e) {
              console.warn('Failed to write EmailLog after send failure:', e);
            }
            try { io.emit('nightoutEmailProgress', { id, index: jobIndex, total, success: false, error: String(sendErr) }); } catch (e) {}
            return { id, success: false, error: String(sendErr) };
          }

          // log success to EmailLog
          try {
            await EmailLog.create({
              nightoutLogId: id,
              cvue: cvue || null,
              studentName: row['Student Name'] || row.studentName || null,
              toEmail: parentEmail,
              ccEmail: studentEmail || null,
              subject,
              body: bodyText,
              success: 1,
              errorMessage: null,
              sentAt: new Date()
            });
          } catch (e) {
            console.warn('Failed to write EmailLog after successful send:', e);
          }

          // emit progress
          io.emit('nightoutEmailProgress', { id, index: jobIndex, total, success: true });

          return { id, success: true, error: null, info };
        } catch (err) {
          try { getIo().emit('nightoutEmailProgress', { id: nightoutIdForProgress, index: index + 1, total, success: false, error: String(err) }); } catch (e) {}
          // log generic failure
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
              sentAt: new Date()
            });
          } catch (e) {
            // ignore
          }
          return { id: nightoutIdForProgress, success: false, error: String(err) };
        }
      });

      // wait for batch completion
      const results = await Promise.all(promises);

      // emit batch finished
      try { getIo().emit('nightoutEmailBatchFinished', { results }); } catch (e) {}

      // small delay to avoid hammering SMTP
      await new Promise(resolve => setTimeout(resolve, 150));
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
  processNightoutReports: processNightoutReportsHandler,
  processNightoutReportsNow: processNightoutReportsInternal,
  getNightoutLogs,
  enqueueSendEmails
};
