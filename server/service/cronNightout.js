// server/service/cronNightout.js

// Load env as early as possible so any required modules can use process.env
require('dotenv').config();

const cron = require('node-cron');
const redis = require('redis');
const { Op, fn, col } = require('sequelize');
const nodemailer = require('nodemailer');
const NightoutReport = require('../models/NightoutReport');
const StudentData = require('../models/StudentData');
const NightoutLog = require('../models/NightoutLog');
const sequelize = require('../config/database');
const { getIo } = require('../socket'); // safe to call; will throw if socket not init
const dayjs = (() => {
  try { return require('dayjs'); } catch (e) { return null; }
})();

const fs = require('fs').promises; // <-- added: write report file
const path = require('path');     // <-- added: build filepath

// If dayjs exists, try to load useful plugins (timezone + utc + customParseFormat)
if (dayjs) {
  try {
    const utc = require('dayjs/plugin/utc');
    const timezone = require('dayjs/plugin/timezone');
    const customParseFormat = require('dayjs/plugin/customParseFormat');
    dayjs.extend(utc);
    dayjs.extend(timezone);
    dayjs.extend(customParseFormat);
  } catch (e) {
    // some plugins might not be available in some environments; continue gracefully
  }
}

const REDIS_URL = `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || 6379}`;
const REDIS_PASS = process.env.REDIS_PASSWORD || undefined;
const REDIS_PROCESSED_SET = 'nightout:processed';

const redisClient = redis.createClient({ url: REDIS_URL, password: REDIS_PASS || undefined });
redisClient.on('error', (err) => console.error('cronNightout: Redis error', err));
redisClient.connect().catch((e) => console.warn('cronNightout: Failed to connect to redis at startup', e));

const UPDATE_WINDOW_MINUTES = parseInt(process.env.NIGHTOUT_UPDATE_WINDOW_MINUTES || '10', 10);
const UPDATE_POLL_SECONDS = parseInt(process.env.NIGHTOUT_UPDATE_POLL_SECONDS || '30', 10);

// Batching size for scanning StudentData table to ensure we iterate all matching rows
const BATCH_SIZE = parseInt(process.env.NIGHTOUT_BATCH_SIZE || '1000', 10);

// NOTE: default cron timezone (used for computing "yesterday" correctly)
const DEFAULT_CRON_TZ = process.env.NODE_CRON_TZ || 'Asia/Kolkata';

function processedKeyForStudent(cvue, lastPunchDate) {
  // Normalize lastPunchDate to DEFAULT_CRON_TZ (IST) for dedupe key
  let lpdDate;
  if (dayjs && dayjs.tz) {
    try {
      lpdDate = dayjs(lastPunchDate).tz(DEFAULT_CRON_TZ).format('YYYY-MM-DD');
    } catch (e) {
      lpdDate = dayjs(lastPunchDate).format('YYYY-MM-DD');
    }
  } else if (dayjs) {
    lpdDate = dayjs(lastPunchDate).format('YYYY-MM-DD');
  } else {
    lpdDate = new Date(lastPunchDate).toISOString().slice(0, 10);
  }
  return `cvue:${String(cvue)}|lpd:${lpdDate}`;
}

/**
 * Compute the "previous day" (one day minus the provided date) in the configured timezone.
 * If dayjs with timezone is available, we use that to ensure 'yesterday' is computed
 * with respect to DEFAULT_CRON_TZ. Otherwise fall back to local Date arithmetic.
 */
function previousDayDate(reference = null) {
  // IMPORTANT: always compute "yesterday" using the *server's current time interpreted in IST*.
  // This avoids cases where a caller passes a Date constructed in UTC or another TZ which would
  // shift the calendar label back one more day when converted.
  if (dayjs && dayjs.tz) {
    try {
      // Use the server's now, interpreted in DEFAULT_CRON_TZ (IST), then subtract one calendar day.
      const nowIst = dayjs().tz(DEFAULT_CRON_TZ);
      return nowIst.subtract(1, 'day').startOf('day').toDate();
    } catch (e) {
      console.warn('cronNightout: previousDayDate dayjs.tz failed, falling back to server-local calc', e);
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    }
  }

  // Fallback: server local clock. Use server's current local date and subtract one calendar day.
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
}
/**
 * Given a targetDate (Date or dayjs-able), treat it as a calendar-day label in DEFAULT_CRON_TZ
 * and return the UTC-window that corresponds to that entire IST-day. This ensures that when
 * LastPunchDate is stored in UTC we can compare using >= startUtc AND < nextStartUtc (half-open).
 */
function utcWindowForIstDate(targetDateOrStr) {
  if (dayjs && dayjs.tz) {
    // Interpret target as a YYYY-MM-DD label in DEFAULT_CRON_TZ
    const startIst = dayjs.tz(typeof targetDateOrStr === 'string' ? targetDateOrStr : dayjs(targetDateOrStr).format('YYYY-MM-DD'), 'YYYY-MM-DD', DEFAULT_CRON_TZ).startOf('day');
    const startUtc = startIst.utc();
    const nextStartUtc = startIst.add(1, 'day').utc();
    // Use ISO without timezone designator to match DB DATETIME stored in UTC ("YYYY-MM-DD HH:mm:ss")
    return {
      startUtcStr: startUtc.format('YYYY-MM-DD HH:mm:ss'),
      nextStartUtcStr: nextStartUtc.format('YYYY-MM-DD HH:mm:ss'),
      targetDateStr: startIst.format('YYYY-MM-DD') // label in IST, used for reporting/filename
    };
  }

  // Fallback: do naive arithmetic using JS Date (assume server local tz == DEFAULT_CRON_TZ ideally)
  const ref = (typeof targetDateOrStr === 'string') ? new Date(targetDateOrStr) : targetDateOrStr;
  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0);
  const startUtcStr = new Date(start.getTime() - (start.getTimezoneOffset() * 60 * 1000)).toISOString().slice(0, 19).replace('T', ' ');
  const nextStart = new Date(start.getTime() + (24 * 60 * 60 * 1000));
  const nextStartUtcStr = new Date(nextStart.getTime() - (nextStart.getTimezoneOffset() * 60 * 1000)).toISOString().slice(0, 19).replace('T', ' ');
  const targetDateStr = start.toISOString().slice(0, 10);
  return { startUtcStr, nextStartUtcStr, targetDateStr };
}

async function sendReportEmail(report, targetDateStr) {
  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      }
    });

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: 'jofrey.joseph@flame.edu.in',
      subject: `Nightout Flagging Report - ${targetDateStr}`,
      text: report
    };

    await transporter.sendMail(mailOptions);
    console.log('cronNightout: Report email sent successfully');
  } catch (e) {
    console.error('cronNightout: Failed to send report email', e);
  }
}

async function processFlaggedStudentsForDay(targetDate) {
  // Always attempt to fetch authoritative IST date from worldtimeapi.org and use that
  // to derive the "previous day" label. This avoids relying on caller-supplied Dates
  // which may have been constructed in UTC and cause off-by-one errors.

  // Lightweight fetch helper (works if node-fetch is installed or Node has global fetch)
  let _fetch = null;
  try {
    _fetch = require('node-fetch');
    if (_fetch && _fetch.default) _fetch = _fetch.default;
  } catch (e) {
    if (typeof global.fetch === 'function') _fetch = global.fetch.bind(global);
  }

  async function getIstDateFromInternet() {
    if (!_fetch) throw new Error('no-fetch');
    const res = await _fetch('http://worldtimeapi.org/api/timezone/Asia/Kolkata');
    if (!res || typeof res.json !== 'function') throw new Error('bad-fetch-response');
    const data = await res.json();
    // data.datetime looks like: "2025-09-21T03:12:45.123456+05:30"
    if (data && data.datetime) {
      return data.datetime.slice(0, 10); // YYYY-MM-DD
    }
    throw new Error('no-datetime');
  }

  // Determine the IST date label (YYYY-MM-DD) to consider as "today" in IST.
  // We'll then subtract one day to get the target (previous day) label.
  let istTodayLabel = null;
  try {
    istTodayLabel = await getIstDateFromInternet();
  } catch (e) {
    // fallback to server clock interpreted in DEFAULT_CRON_TZ
    if (dayjs && dayjs.tz) {
      istTodayLabel = dayjs().tz(DEFAULT_CRON_TZ).format('YYYY-MM-DD');
    } else {
      const now = new Date();
      // assume server local time is IST or accept its local date
      istTodayLabel = now.toISOString().slice(0, 10);
    }
  }

  // compute the previous (target) day label in IST
  let targetLabel; // YYYY-MM-DD
  if (dayjs && dayjs.tz) {
    targetLabel = dayjs(istTodayLabel).tz(DEFAULT_CRON_TZ).subtract(1, 'day').format('YYYY-MM-DD');
  } else {
    const parts = istTodayLabel.split('-').map(p => parseInt(p, 10));
    const dt = new Date(parts[0], parts[1] - 1, parts[2] - 1);
    targetLabel = dt.toISOString().slice(0, 10);
  }

  // From here on we use targetLabel as the calendar-day label in IST (ignores incoming targetDate)
  const { startUtcStr, nextStartUtcStr, targetDateStr } = utcWindowForIstDate(targetLabel);
  const scanResults = [];
  let totalOut = 0;

  for (let scanNum = 1; scanNum <= 2; scanNum++) {
    // Fetch total count before each scan using raw SQL (use UTC window to match stored UTC datetimes)
    let currentTotalOut = 0;
    try {
      const query = `SELECT COUNT(*) as count FROM \`${StudentData.tableName}\` WHERE \`IN-OUT\` = 'OUT' AND \`Last Punch Date\` >= :startUtcStr AND \`Last Punch Date\` < :nextStartUtcStr`;
      const replacements = { startUtcStr, nextStartUtcStr };
      const [rows] = await sequelize.query(query, { replacements, type: sequelize.QueryTypes.SELECT });
      // sequelize with QueryTypes.SELECT typically returns an array of objects; rows may be array or object depending on dialect
      if (Array.isArray(rows)) {
        currentTotalOut = rows[0] && rows[0].count ? rows[0].count : 0;
      } else if (rows && rows.count !== undefined) {
        currentTotalOut = rows.count;
      } else {
        // some sequelize versions return results differently
        currentTotalOut = 0;
      }
      if (scanNum === 1) totalOut = currentTotalOut;
    } catch (err) {
      console.error(`cronNightout: Failed to fetch total OUT records for scan ${scanNum}`, err);
      // Continue with 0, but record error
    }

    const result = { totalOut: currentTotalOut, checked: 0, inserted: 0, skipped: 0, duplicates: 0, errors: [], skippedDetails: [] };

    try {
      // Build the where clause once - compare Last Punch Date against the UTC window
      const whereClause = {
        [Op.and]: [
          { INOUT: 'OUT' },
          sequelize.where(col('Last Punch Date'), { [Op.gte]: startUtcStr }),
          sequelize.where(col('Last Punch Date'), { [Op.lt]: nextStartUtcStr })
        ]
      };

      // Use batching (limit/offset) to guarantee scanning all matching rows
      let offset = 0;
      while (true) {
        const students = await StudentData.findAll({
          where: whereClause,
          raw: true,
          limit: BATCH_SIZE,
          offset
        });

        if (!Array.isArray(students) || students.length === 0) {
          break;
        }

        for (const student of students) {
          try {
            result.checked++;
            const cvue = student.StudentCvueNo;

            if (!cvue) {
              const reason = 'missing_cvue';
              result.skipped++;
              result.skippedDetails.push({ cvue: null, reason, studentName: student.StudentName || null });
              console.log(`cronNightout: skipped (no CVUE) studentName='${student.StudentName || '(no-name)'}' reason=${reason}`);
              continue;
            }

            // Normalize IN-OUT
            const inoutVal = student.INOUT || student['IN-OUT'] || null;
            const normalized = (typeof inoutVal === 'string') ? inoutVal.trim().toUpperCase() : (inoutVal || '');
            if (normalized !== 'OUT') {
              const reason = `not_OUT (INOUT='${String(inoutVal)}')`;
              result.skipped++;
              result.skippedDetails.push({ cvue, reason });
              console.log(`cronNightout: skipped cvue=${cvue} reason=${reason}`);
              continue;
            }

            // Check if student exists in nightout_report
            let hasNightoutRequest = false;
            try {
              const requestCount = await NightoutReport.count({ where: { cvueStudentNumber: cvue } });
              hasNightoutRequest = requestCount > 0;
            } catch (e) {
              result.errors.push(`NightoutReport count failed for CVUE ${cvue}: ${e.message || e}`);
              console.error('cronNightout: NightoutReport count error for cvue=', cvue, e);
              continue;
            }

            if (hasNightoutRequest) {
              // Fetch one NightoutReport row for this cvue (we'll do robust date-only check in JS)
              let r = null;
              try {
                r = await NightoutReport.findOne({
                  where: { cvueStudentNumber: cvue },
                  order: [['returnDate', 'DESC']],
                  raw: true
                });
              } catch (e) {
                result.errors.push(`NightoutReport findOne failed for CVUE ${cvue}: ${e.message || e}`);
                console.error('cronNightout: NightoutReport.findOne error for cvue=', cvue, e);
                r = null;
              }

              if (r && r.returnDate) {
                // r.returnDate may be stored as a string like D/M/YY or D/M/YYYY, or as a proper date.
                // We treat it as a date-only label and parse using dayjs (prefer parsing in DEFAULT_CRON_TZ).
                let returnDateLabel;
                try {
                  if (typeof r.returnDate === 'string') {
                    // Try to parse common slash formats
                    if (dayjs && dayjs.tz) {
                      // Accept both D/M/YYYY and D/M/YY
                      const parsed = dayjs(r.returnDate, ['D/M/YYYY', 'D/M/YY', 'DD/MM/YYYY', 'DD/MM/YY'], true);
                      if (parsed.isValid()) {
                        // Format as YYYY-MM-DD in IST label
                        returnDateLabel = parsed.tz(DEFAULT_CRON_TZ).format('YYYY-MM-DD');
                      } else {
                        // Attempt loose parse
                        const loose = dayjs(r.returnDate);
                        returnDateLabel = loose.isValid() ? loose.tz(DEFAULT_CRON_TZ).format('YYYY-MM-DD') : null;
                      }
                    } else if (dayjs) {
                      const parsed = dayjs(r.returnDate, ['D/M/YYYY', 'D/M/YY', 'DD/MM/YYYY', 'DD/MM/YY'], true);
                      returnDateLabel = parsed.isValid() ? parsed.format('YYYY-MM-DD') : dayjs(r.returnDate).isValid() ? dayjs(r.returnDate).format('YYYY-MM-DD') : null;
                    } else {
                      // Fallback: try to split by '/'
                      const parts = r.returnDate.split('/').map(p => p.trim());
                      if (parts.length >= 3) {
                        const d = parts[0].padStart(2, '0');
                        const m = parts[1].padStart(2, '0');
                        let y = parts[2];
                        if (y.length === 2) {
                          // assume 20xx for two-digit years (common for modern data)
                          y = `20${y}`;
                        }
                        returnDateLabel = `${y}-${m}-${d}`;
                      } else {
                        returnDateLabel = null;
                      }
                    }
                  } else if (r.returnDate instanceof Date) {
                    // Date object
                    if (dayjs && dayjs.tz) {
                      returnDateLabel = dayjs(r.returnDate).tz(DEFAULT_CRON_TZ).format('YYYY-MM-DD');
                    } else if (dayjs) {
                      returnDateLabel = dayjs(r.returnDate).format('YYYY-MM-DD');
                    } else {
                      returnDateLabel = r.returnDate.toISOString().slice(0, 10);
                    }
                  } else {
                    // Unknown type: coerce to string and try
                    const s = String(r.returnDate);
                    const parsed = dayjs && dayjs.tz ? dayjs(s, ['D/M/YYYY', 'D/M/YY', 'YYYY-MM-DD'], true) : (dayjs ? dayjs(s) : null);
                    returnDateLabel = (parsed && parsed.isValid()) ? parsed.format('YYYY-MM-DD') : null;
                  }
                } catch (e) {
                  returnDateLabel = null;
                }

                // Now compare labels (both are YYYY-MM-DD strings in DEFAULT_CRON_TZ)
                if (returnDateLabel && returnDateLabel >= targetDateStr) {
                  const reason = `valid_nightout_request_until_${r.returnDate}`;
                  result.skipped++;
                  result.skippedDetails.push({ cvue, reason, returnDate: r.returnDate });
                  console.log(`cronNightout: skipped cvue=${cvue} - valid permission until ${r.returnDate} (parsed ${returnDateLabel} against ${targetDateStr})`);
                  continue;
                }
              }
            }

            // If we reach here, student has no valid permission for target date
            // Proceed with flagging logic......

            const pkey = processedKeyForStudent(cvue, student.LastPunchDate);

            // Check dedupe set (Redis); fallback to sMembers if sIsMember not supported
            let isMember = false;
            try {
              if (redisClient.sIsMember) {
                isMember = await redisClient.sIsMember(REDIS_PROCESSED_SET, pkey);
              } else {
                const members = await redisClient.sMembers(REDIS_PROCESSED_SET);
                isMember = members.includes(pkey);
              }
            } catch (e) {
              try {
                const members = await redisClient.sMembers(REDIS_PROCESSED_SET);
                isMember = members.includes(pkey);
              } catch (err) {
                console.warn('cronNightout: Redis processed check failed, continuing without dedupe check', err);
                isMember = false;
              }
            }
            if (isMember) {
              const reason = 'redis_dedup';
              result.duplicates++;
              result.skippedDetails.push({ cvue, reason });
              console.log(`cronNightout: duplicate (redis) cvue=${cvue} reason=${reason}`);
              continue;
            }

            // dedupe by checking NightoutLog existence
            let exists = null;
            try {
              exists = await NightoutLog.findOne({
                where: {
                  cvueStudentNumber: cvue,
                  lastPunchDate: student.LastPunchDate
                },
                raw: true
              });
            } catch (e) {
              // DB check error: record and skip this student to avoid double-inserts
              result.errors.push(`NightoutLog.findOne failed for CVUE ${cvue}: ${e.message || e}`);
              console.error('cronNightout: NightoutLog.findOne error for cvue=', cvue, e);
              continue;
            }

            if (exists) {
              try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e) { /* ignore */ }
              const reason = 'nightoutlog_exists';
              result.duplicates++;
              result.skippedDetails.push({ cvue, reason });
              console.log(`cronNightout: duplicate (NightoutLog) cvue=${cvue} reason=${reason}`);
              continue;
            }

            // prepare payload
            const payload = {
              cvueStudentNumber: cvue,
              batch: student.Batch || null,
              studentName: student.StudentName || null,
              gender: student.Gender || null,
              emailId: student.EmailID || student['Email ID'] || null,
              inOut: 'OUT',
              deviceName: student.DeviceName || student['Device Name'] || null,
              deviceId: student.DeviceId || student['DeviceId'] || null,
              lastPunchDate: student.LastPunchDate || student['Last Punch Date'] || null,
              fatherEmailId: student.FatherEmailID || student['Father Email ID'] || null,
              motherEmailId: student.MotherEmailID || student['Mother Email ID'] || null,
            };

            // insert
            let createdLog = null;
            try {
              await sequelize.transaction(async (tx) => {
                createdLog = await NightoutLog.create(payload, { transaction: tx });
              });
            } catch (e) {
              result.errors.push(`DB insert failed for CVUE ${cvue}: ${e.message || e}`);
              console.error('cronNightout: DB insert failed for cvue=', cvue, e);
              continue;
            }

            // mark processed in redis
            try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e) { console.warn('cronNightout: sAdd failed', e); }

            // emit socket event if available
            try {
              const io = getIo();
              io.emit('nightoutFlagged', { cvue, payload, created: createdLog });
            } catch (e) {
              // socket not ready or other problem - not fatal
            }

            result.inserted++;
          } catch (errRow) {
            console.error('cronNightout: error processing student', errRow);
            result.errors.push(String(errRow));
          }
        } // end for each student in batch

        // progress offset
        offset += students.length;
      } // end while (batches)
    } catch (err) {
      console.error('cronNightout: main error', err);
      result.errors.push(String(err));
    }

    scanResults.push(result);
  }

  // write a text report file to the same folder as this script
  try {
    // Consolidate all skippedDetails across scans so the file contains *every* skipped entry in one place
    const allSkippedDetails = scanResults.reduce((acc, s) => {
      if (Array.isArray(s.skippedDetails) && s.skippedDetails.length) {
        acc.push(...s.skippedDetails);
      }
      return acc;
    }, []);

    const out = {
      targetDate: targetDateStr,
      generatedAt: (dayjs && dayjs.tz) ? dayjs().tz(DEFAULT_CRON_TZ).format() : new Date().toISOString(),
      scanResults,
      skippedDetailsAll: allSkippedDetails // <-- new consolidated list
    };
    const filename = path.resolve(__dirname, `nightout_report_${targetDateStr}_${Date.now()}.txt`);
    await fs.writeFile(filename, JSON.stringify(out, null, 2), 'utf8');
    console.log(`cronNightout: saved report to ${filename}`);
  } catch (e) {
    console.error('cronNightout: failed to write report file', e);
  }

  // For compatibility, return the scanResults
  return scanResults;
}

let monitorRunning = false;
async function startNightoutUpdateMonitor() {
  if (monitorRunning) return;
  monitorRunning = true;
  console.log(`cronNightout: starting monitor (window=${UPDATE_WINDOW_MINUTES}m, poll=${UPDATE_POLL_SECONDS}s)`);

  async function pollOnce() {
    try {

      const now = new Date();
      const threshold = new Date(now.getTime() - (UPDATE_WINDOW_MINUTES * 60 * 1000));

      const candidates = await NightoutLog.findAll({
        where: {
          createdAt: { [Op.gte]: threshold },
          [Op.or]: [
            { inOut: { [Op.ne]: 'IN' } },
            { inOut: null }
          ]
        },
        raw: false,
        limit: 500
      });

      if (!Array.isArray(candidates) || candidates.length === 0) return;

      for (const nlog of candidates) {
        try {
          const cvue = nlog.cvueStudentNumber || nlog['CVUE Student Number'] || null;
          if (!cvue) continue;

          const student = await StudentData.findOne({ where: { StudentCvueNo: cvue }, raw: true });
          if (!student) continue;

          const inoutVal = student.INOUT || student['IN-OUT'] || null;
          const normalized = (typeof inoutVal === 'string') ? inoutVal.trim().toUpperCase() : (inoutVal || null);

          if (normalized === 'IN') {
            const prev = (typeof nlog.inOut === 'string') ? nlog.inOut : (nlog['IN-OUT'] || null);
            try {
              await sequelize.transaction(async (tx) => {
                await nlog.destroy({ transaction: tx });
              });
            } catch (e) {
              console.warn(`cronNightout: failed to remove NightoutLog id=${nlog.id}`, e);
              continue;
            }

            try {
              const io = getIo();
              io.emit('nightoutRemoved', { nightoutId: nlog.id, cvue, previousInOut: prev, action: 'removed' });
            } catch (e) { /* ignore socket errors */ }

            console.log(`cronNightout: NightoutLog id=${nlog.id} cvue=${cvue} removed (was ${prev})`);
          }
        } catch (inner) {
          console.error('cronNightout: monitor inner error', inner);
        }
      }
    } catch (err) {
      console.error('cronNightout: monitor poll error', err);
    }
  }

  // schedule repeated polling
  setInterval(() => {
    pollOnce().catch(e => console.error('cronNightout: monitor scheduled poll failed', e));
  }, Math.max(5000, UPDATE_POLL_SECONDS * 1000));
}

// start cron schedule & monitor
// NOTE: We force the schedule expression to run at 12:01 AM daily ('1 0 * * *')
// and use an explicit timezone default so it runs at that local midnight regardless of system TZ.
const FORCED_SCHEDULE_EXPR = '1 0 * * *';

function startNightoutCron(scheduleExpr = FORCED_SCHEDULE_EXPR) {
  console.log(`cronNightout: scheduling flagged students check with '${scheduleExpr}' (timezone=${DEFAULT_CRON_TZ})`);

  // Schedule repeating job at 12:01 AM (forced schedule expression)
  cron.schedule(scheduleExpr, async () => {
    try {
      const runDate = new Date();
      const previousDay = previousDayDate(runDate);
      const res = await processFlaggedStudentsForDay(previousDay);
      if (process.env.DEBUG === '1') console.log('cronNightout: scheduled run result', res);

      setTimeout(async () => {
        try {
          const { startUtcStr, nextStartUtcStr, targetDateStr } = utcWindowForIstDate(previousDay);
          let totalOut = 0;
          try {
            const query = `SELECT COUNT(*) as count FROM \`${StudentData.tableName}\` WHERE \`IN-OUT\` = 'OUT' AND \`Last Punch Date\` >= :startUtcStr AND \`Last Punch Date\` < :nextStartUtcStr`;
            const [rows] = await sequelize.query(query, {
              replacements: { startUtcStr, nextStartUtcStr },
              type: sequelize.QueryTypes.SELECT
            });
            if (Array.isArray(rows)) {
              totalOut = rows[0] && rows[0].count ? rows[0].count : 0;
            } else if (rows && rows.count !== undefined) {
              totalOut = rows.count;
            }
          } catch (err) {
            console.error('cronNightout: Failed to fetch total OUT records for final report', err);
          }

          const flaggedCount = await NightoutLog.count({
            where: {
              [Op.and]: [
                sequelize.where(col('Last Punch Date'), { [Op.gte]: startUtcStr }),
                sequelize.where(col('Last Punch Date'), { [Op.lt]: nextStartUtcStr })
              ]
            }
          });

          let report = `Total records with OUT: ${totalOut}\n`;
          report += `First Scan: Students Scanned: ${res[0].checked} batchwise, FLAGGED: ${res[0].inserted}\n`;
          report += `Second Scan: Students Scanned: ${res[1].checked} batchwise, FLAGGED: ${res[1].inserted}\n`;
          report += `Final Flagged after update window: ${flaggedCount}\n`;

          console.log(`cronNightout: Flagging report for ${targetDateStr}:\n${report}`);
          await sendReportEmail(report, targetDateStr);
        } catch (err) {
          console.error('cronNightout: delayed report error', err);
        }
      }, UPDATE_WINDOW_MINUTES * 60 * 1000);
    } catch (err) {
      console.error('cronNightout: scheduled run error', err);
    }
  }, { timezone: DEFAULT_CRON_TZ });

  // start the independent monitor
  startNightoutUpdateMonitor().catch(e => console.error('cronNightout: failed to start monitor', e));

  return {
    runNow: processFlaggedStudentsForDay
  };
}

module.exports = {
  startNightoutCron,
  processFlaggedStudentsForDay,
  startNightoutUpdateMonitor
};

// --- Minimal additions below: when this file is run directly, start the cron and run immediately ---
// These additions only run when executed directly (require.main === module) and do not alter exported behavior.

if (require.main === module) {
  // Global error logging to ensure errors are printed
  process.on('uncaughtException', (err) => {
    console.error('cronNightout: uncaughtException', err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('cronNightout: unhandledRejection', reason);
  });

  // We pass the forced schedule expression here as well so running directly also uses 12:01 AM.
  const scheduleExpr = FORCED_SCHEDULE_EXPR;
  console.log(`cronNightout: running as script — starting cron with schedule '${scheduleExpr}' (timezone=${DEFAULT_CRON_TZ})`);

  // Start the cron and monitor (this will also already run the "initial run for yesterday" inside startNightoutCron)
  startNightoutCron(scheduleExpr);

}
