// server/service/cronNightout.js
const cron = require('node-cron');
const redis = require('redis');
const { Op } = require('sequelize');
const NightoutReport = require('../models/NightoutReport');
const StudentData = require('../models/StudentData');
const NightoutLog = require('../models/NightoutLog');
const sequelize = require('../config/database');
const { getIo } = require('../socket'); // safe to call; will throw if socket not init
const dayjs = (() => {
  try { return require('dayjs'); } catch (e) { return null; }
})();

require('dotenv').config();

const REDIS_URL = `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || 6379}`;
const REDIS_PASS = process.env.REDIS_PASSWORD || undefined;
const REDIS_PROCESSED_SET = 'nightout:processed';

const redisClient = redis.createClient({ url: REDIS_URL, password: REDIS_PASS || undefined });
redisClient.on('error', (err) => console.error('cronNightout: Redis error', err));
redisClient.connect().catch((e) => console.warn('cronNightout: Failed to connect to redis at startup', e));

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
  } catch (e) { /* ignore */ }
  return null;
}

function processedKeyForReport(row) {
  const caseNo = row.caseNumber || row['Case Number'] || null;
  if (caseNo && String(caseNo).trim() !== '') return `case:${String(caseNo).trim()}`;
  const cvue = row.cvueStudentNumber || row['CVUE Student Number'] || row['Student Cvue No.'] || '';
  const rdate = row.returnDate || row['Return Date'] || '';
  return `cvue:${String(cvue)}|rd:${String(rdate)}`;
}

async function processNightoutReportsOnce() {
  const result = { checked: 0, inserted: 0, skipped: 0, duplicates: 0, errors: [] };
  try {
    const rows = await NightoutReport.findAll({
      attributes: ['caseNumber', 'studentBatch', 'contactName', 'contactEmail', 'cvueStudentNumber', 'departureDate', 'returnDate', 'purposeOfTheVisit', 'rcEmail', 'dateTimeOpened'],
      raw: true
    });
    if (!Array.isArray(rows) || rows.length === 0) {
      return result;
    }

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

    for (const r of rows) {
      try {
        result.checked++;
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
        if (!retDateObj) { result.skipped++; continue; }
        if (retDateObj.getTime() >= todayStart.getTime()) { continue; } // not past due

        const pkey = processedKeyForReport(row);

        // Check dedupe set
        let isMember = false;
        try {
          isMember = await redisClient.sIsMember ? await redisClient.sIsMember(REDIS_PROCESSED_SET, pkey) : (await redisClient.sMembers(REDIS_PROCESSED_SET)).includes(pkey);
        } catch (e) {
          // fallback to sMembers includes if sIsMember not exposed
          try {
            const members = await redisClient.sMembers(REDIS_PROCESSED_SET);
            isMember = members.includes(pkey);
          } catch (err) {
            console.warn('cronNightout: Redis processed check failed, continuing without dedupe check', err);
            isMember = false;
          }
        }
        if (isMember) { result.duplicates++; continue; }

        const cvue = row.cvueStudentNumber;
        if (!cvue) { result.errors.push(`Missing CVUE for case ${row.caseNumber || '(no-case)'}`); continue; }

        // fetch student record
        const student = await StudentData.findOne({ where: { StudentCvueNo: cvue }, raw: true });
        if (!student) {
          result.errors.push(`No studentdata row for CVUE ${cvue}`);
          try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e) {}
          continue;
        }

        // determine IN-OUT
        const inoutVal = student.INOUT || student['IN-OUT'] || (student.INOUT === undefined ? null : student.INOUT);
        const normalized = (typeof inoutVal === 'string') ? inoutVal.trim().toUpperCase() : (inoutVal || '');
        if (!(normalized === 'OUT' || normalized === 'NO PUNCH')) {
          // mark processed so we don't re-check this report; optional - we do add marker
          try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e){}
          continue;
        }

        // prepare payload matching NightoutLog model attributes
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

        // dedupe by checking NightoutLog existence (use attribute names)
        let exists = await NightoutLog.findOne({
          where: {
            cvueStudentNumber: cvue,
            // try matching Date/Time Opened or Return Date if provided
            // we'll check createdAt separately in case
            [Op.or]: [
              { dateTimeOpened: String(payload.dateTimeOpened || '') },
              { returnDate: String(payload.returnDate || '') }
            ]
          },
          raw: true
        });

        if (exists) {
          try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e){}
          result.duplicates++;
          continue;
        }

        // insert
        try {
          await sequelize.transaction(async (tx) => {
            await NightoutLog.create(payload, { transaction: tx });
          });
        } catch (e) {
          result.errors.push(`DB insert failed for CVUE ${cvue}: ${e.message || e}`);
          continue;
        }

        // mark processed
        try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e) { console.warn('cronNightout: sAdd failed', e); }

        // emit socket event if available
        try {
          const io = getIo();
          io.emit('nightoutFlagged', { cvue, payload });
        } catch (e) {
          // socket not ready or other problem - not fatal
        }

        result.inserted++;
      } catch (errRow) {
        console.error('cronNightout: error processing row', errRow);
        result.errors.push(String(errRow));
      }
    } // end for
  } catch (err) {
    console.error('cronNightout: main error', err);
    result.errors.push(String(err));
  }

  return result;
}

function startNightoutCron(scheduleExpr = '*/30 * * * * *') {
  console.log(`cronNightout: scheduling reports check with '${scheduleExpr}'`);
  // run immediately once
  processNightoutReportsOnce().then(r => {
    console.log('cronNightout: initial run result', r);
  }).catch(e => console.error('cronNightout: initial run failed', e));

  // schedule repeating job
  cron.schedule(scheduleExpr, async () => {
    try {
      const res = await processNightoutReportsOnce();
      if (process.env.DEBUG === '1') console.log('cronNightout: scheduled run result', res);
    } catch (err) {
      console.error('cronNightout: scheduled run error', err);
    }
  }, { timezone: process.env.NODE_CRON_TZ || undefined });

  return {
    runNow: processNightoutReportsOnce
  };
}

module.exports = {
  startNightoutCron,
  processNightoutReportsOnce
};
