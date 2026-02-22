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
const logger = require('../utils/logger');
const dayjs = (() => {
  try { return require('dayjs'); } catch (e) { return null; }
})();
const fs = require('fs').promises; // <-- added: write report file
const path = require('path'); // <-- added: build filepath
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
redisClient.on('error', (err) => logger.error('cronNightout: Redis error', err));
redisClient.connect().catch((e) => logger.warn('cronNightout: Failed to connect to redis at startup', e));
const UPDATE_WINDOW_MINUTES = parseInt(process.env.NIGHTOUT_UPDATE_WINDOW_MINUTES || '10', 10);
const UPDATE_POLL_SECONDS = parseInt(process.env.NIGHTOUT_UPDATE_POLL_SECONDS || '30', 10);
// Batching size for scanning StudentData table to ensure we iterate all matching rows
const BATCH_SIZE = parseInt(process.env.NIGHTOUT_BATCH_SIZE || '1000', 10);
// NOTE: default cron timezone (used for computing "yesterday" correctly)
const DEFAULT_CRON_TZ = process.env.NODE_CRON_TZ || 'Asia/Kolkata';
// New env-driven offset: how many minutes from IST midnight to start the window (default 0)
const WINDOW_START_OFFSET_MINUTES = parseInt(process.env.NIGHTOUT_WINDOW_START_OFFSET_MINUTES || '0', 10);
const NIGHTOUT_FLAG_BUFFER_MINUTES = parseInt(process.env.NIGHTOUT_FLAG_BUFFER_MINUTES || '3', 10);
const NIGHTOUT_LATE_PUNCH_WINDOW_MINUTES = parseInt(process.env.NIGHTOUT_LATE_PUNCH_WINDOW_MINUTES || '60', 10);
const FORCED_SCHEDULE_EXPR = process.env.FORCED_SCHEDULE_EXPR || '5 0 * * *';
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
      logger.warn('cronNightout: previousDayDate dayjs.tz failed, falling back to server-local calc', e);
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
 * and return the IST-window that corresponds to that IST-day, optionally shifted forward by
 * `startOffsetMinutes`. This ensures that when LastPunchDate is stored in IST we can compare using
 * >= startIst AND < nextStartIst (half-open).
 */
function istWindowForIstDate(targetDateOrStr, startOffsetMinutes = 0) {
  if (dayjs && dayjs.tz) {
    // Interpret target as a YYYY-MM-DD label in DEFAULT_CRON_TZ
    const label = (typeof targetDateOrStr === 'string') ? targetDateOrStr : dayjs(targetDateOrStr).format('YYYY-MM-DD');
    // start of IST day, then add offset (minutes) to shift the window start forward in the IST day
    const startIst = dayjs.tz(label, 'YYYY-MM-DD', DEFAULT_CRON_TZ).startOf('day').add(startOffsetMinutes, 'minute');
    // end of window is the start of the next IST calendar day (i.e. midnight next day)
    const endIst = dayjs.tz(label, 'YYYY-MM-DD', DEFAULT_CRON_TZ).add(1, 'day').startOf('day');
    // Use format without timezone designator to match DB DATETIME stored in IST ("YYYY-MM-DD HH:mm:ss")
    return {
      startStr: startIst.format('YYYY-MM-DD HH:mm:ss'),
      nextStartStr: endIst.format('YYYY-MM-DD HH:mm:ss'),
      targetDateStr: startIst.format('YYYY-MM-DD') // label in IST, used for reporting/filename
    };
  }
  // Fallback: do naive arithmetic using JS Date (assume server local tz == DEFAULT_CRON_TZ ideally)
  const ref = (typeof targetDateOrStr === 'string') ? new Date(targetDateOrStr) : targetDateOrStr;
  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0);
  const startWithOffset = new Date(start.getTime() + startOffsetMinutes * 60 * 1000);
  const pad = (n) => n.toString().padStart(2, '0');
  const startStr = `${startWithOffset.getFullYear()}-${pad(startWithOffset.getMonth() + 1)}-${pad(startWithOffset.getDate())} ${pad(startWithOffset.getHours())}:${pad(startWithOffset.getMinutes())}:${pad(startWithOffset.getSeconds())}`;
  const nextStart = new Date(start.getTime() + (24 * 60 * 60 * 1000));
  const nextStartStr = `${nextStart.getFullYear()}-${pad(nextStart.getMonth() + 1)}-${pad(nextStart.getDate())} ${pad(nextStart.getHours())}:${pad(nextStart.getMinutes())}:${pad(nextStart.getSeconds())}`;
  const targetDateStr = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  return { startStr, nextStartStr, targetDateStr };
}
async function sendReportEmail(report, targetDateStr) {
  try {
    const transporter = nodemailer.createTransporter({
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
      to: 'sysadmin@flame.edu.in',
      subject: `Nightout Flagging Report - ${targetDateStr}`,
      text: report
    };
    await transporter.sendMail(mailOptions);
    logger.info('cronNightout: Report email sent successfully');
  } catch (e) {
    logger.error('cronNightout: Failed to send report email', e);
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
  // Use configurable start offset (default set above)
  const { startStr, nextStartStr, targetDateStr } = istWindowForIstDate(targetLabel, WINDOW_START_OFFSET_MINUTES);
  const startDate = new Date(startStr);
  const nextStartDate = new Date(nextStartStr);
  const scanResults = [];
  let totalOut = 0;
  for (let scanNum = 1; scanNum <= 2; scanNum++) {
    // Fetch total count before each scan using raw SQL (use IST window to match stored IST datetimes)
    let currentTotalOut = 0;
    try {
      const query = `SELECT COUNT(*) as count FROM \`${StudentData.tableName}\` WHERE \`IN-OUT\` = 'OUT' AND \`Last Punch Date\` >= :startStr AND \`Last Punch Date\` < :nextStartStr`;
      const replacements = { startStr, nextStartStr };
      const rows = await sequelize.query(query, { replacements, type: sequelize.QueryTypes.SELECT });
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
      logger.error(`cronNightout: Failed to fetch total OUT records for scan ${scanNum}`, err);
      // Continue with 0, but record error
    }
    const result = { totalOut: currentTotalOut, checked: 0, inserted: 0, skipped: 0, duplicates: 0, errors: [], skippedDetails: [] };
    try {
      // Build the where clause once - compare Last Punch Date against the IST window
      const whereClause = {
        [Op.and]: [
          // Use exact column name via col('IN-OUT') to match the DB column (not the JS property)
          sequelize.where(col('IN-OUT'), { [Op.eq]: 'OUT' }),
          sequelize.where(col('Last Punch Date'), { [Op.gte]: startStr }),
          sequelize.where(col('Last Punch Date'), { [Op.lt]: nextStartStr })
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
        for (let student of students) {
          try {
            result.checked++;
            const cvue = student.StudentCvueNo;
            if (!cvue) {
              const reason = 'missing_cvue';
              result.skipped++;
              result.skippedDetails.push({ cvue: null, reason, studentName: student.StudentName || null });
              logger.info(`cronNightout: skipped (no CVUE) studentName='${student.StudentName || '(no-name)'}' reason=${reason}`);
              continue;
            }
            // Normalize IN-OUT
            const inoutVal = student.INOUT || student['IN-OUT'] || null;
            const normalized = (typeof inoutVal === 'string') ? inoutVal.trim().toUpperCase() : (inoutVal || '');
            if (normalized !== 'OUT') {
              const reason = `not_OUT (INOUT='${String(inoutVal)}')`;
              result.skipped++;
              if (result.skippedDetails.length < 500) {
                result.skippedDetails.push({ cvue, reason });
              }
              logger.info(`cronNightout: skipped cvue=${cvue} reason=${reason}`);
              continue;
            }
            // Check if student has a valid nightout_report that covers the target date
            let hasValidNightoutRequest = false;
            try {
              const reports = await NightoutReport.findAll({
                where: sequelize.where(col('`CVUE Student Number`'), cvue),
                raw: true
              });
              for (const r of reports) {
                // Parse departureDate and returnDate
                let departureDateLabel = null;
                let returnDateLabel = null;
                // Parse function for dates
                const parseDate = (dateStr) => {
                  let label = null;
                  try {
                    if (typeof dateStr === 'string') {
                      // Prefer D/M/YYYY formats
                      if (dayjs && dayjs.tz) {
                        const parsed = dayjs(dateStr, ['D/M/YYYY', 'DD/MM/YYYY'], true);
                        if (parsed.isValid()) {
                          label = parsed.tz(DEFAULT_CRON_TZ).format('YYYY-MM-DD');
                        } else {
                          const loose = dayjs(dateStr);
                          label = loose.isValid() ? loose.tz(DEFAULT_CRON_TZ).format('YYYY-MM-DD') : null;
                        }
                      } else if (dayjs) {
                        const parsed = dayjs(dateStr, ['D/M/YYYY', 'DD/MM/YYYY'], true);
                        label = parsed.isValid() ? parsed.format('YYYY-MM-DD') : dayjs(dateStr).isValid() ? dayjs(dateStr).format('YYYY-MM-DD') : null;
                      } else {
                        // Fallback: split by '/'
                        const parts = dateStr.split('/').map(p => p.trim());
                        if (parts.length >= 3) {
                          const d = parts[0].padStart(2, '0');
                          const m = parts[1].padStart(2, '0');
                          let y = parts[2];
                          if (y.length === 2) {
                            y = `20${y}`;
                          }
                          label = `${y}-${m}-${d}`;
                        }
                      }
                    } else if (dateStr instanceof Date) {
                      if (dayjs && dayjs.tz) {
                        label = dayjs(dateStr).tz(DEFAULT_CRON_TZ).format('YYYY-MM-DD');
                      } else if (dayjs) {
                        label = dayjs(dateStr).format('YYYY-MM-DD');
                      } else {
                        label = dateStr.toISOString().slice(0, 10);
                      }
                    } else {
                      const s = String(dateStr);
                      const parsed = dayjs && dayjs.tz ? dayjs(s, ['D/M/YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'], true) : (dayjs ? dayjs(s) : null);
                      label = (parsed && parsed.isValid()) ? parsed.format('YYYY-MM-DD') : null;
                    }
                  } catch (e) {
                    label = null;
                  }
                  return label;
                };
                departureDateLabel = parseDate(r.departureDate);
                returnDateLabel = parseDate(r.returnDate);
                if (departureDateLabel && returnDateLabel && departureDateLabel <= targetDateStr && returnDateLabel >= targetDateStr) {
                  hasValidNightoutRequest = true;
                  const reason = `valid_nightout_request_from_${r.departureDate}_to_${r.returnDate}`;
                  result.skipped++;
                  if (result.skippedDetails.length < 500) {
                    result.skippedDetails.push({ cvue, reason, departureDate: r.departureDate, returnDate: r.returnDate });
                  }
                  logger.info(`cronNightout: skipped cvue=${cvue} - valid permission from ${r.departureDate} to ${r.returnDate} (parsed ${departureDateLabel} <= ${targetDateStr} <= ${returnDateLabel})`);
                  break; // No need to check further reports
                }
              }
            } catch (e) {
              result.errors.push(`NightoutReport fetch failed for CVUE ${cvue}: ${e.message || e}`);
              logger.error('cronNightout: NightoutReport error for cvue=', cvue, e);
              continue;
            }
            if (hasValidNightoutRequest) {
              continue;
            }
            // Re-check current status to handle races with late writes
            const now = new Date();
            const bufferTime = new Date(now.getTime() - NIGHTOUT_FLAG_BUFFER_MINUTES * 60 * 1000);
            let currentStudent;
            try {
              currentStudent = await StudentData.findOne({
                where: { StudentCvueNo: cvue },
                raw: true
              });
            } catch (fetchErr) {
              result.errors.push(`Re-fetch failed for CVUE ${cvue}: ${fetchErr.message || fetchErr}`);
              logger.error('cronNightout: Re-fetch error for cvue=', cvue, fetchErr);
              continue;
            }
            if (!currentStudent) {
              const reason = 'row_missing_on_recheck';
              result.skipped++;
              if (result.skippedDetails.length < 500) {
                result.skippedDetails.push({ cvue, reason });
              }
              logger.info(`cronNightout: skipped cvue=${cvue} reason=${reason}`);
              continue;
            }
            const currentInoutVal = currentStudent.INOUT || currentStudent['IN-OUT'] || null;
            const normalizedCurrent = (typeof currentInoutVal === 'string') ? currentInoutVal.trim().toUpperCase() : (currentInoutVal || '');
            const currentLastPunch = currentStudent.LastPunchDate || currentStudent['Last Punch Date'] || null;
            const currentLastPunchDate = new Date(currentLastPunch);
            // Special check for late punches: if LastPunchDate is in the late window before midnight and status is IN,
            // assume it's a delayed IN punch and skip flagging
            const lateWindowStart = new Date(nextStartDate.getTime() - NIGHTOUT_LATE_PUNCH_WINDOW_MINUTES * 60 * 1000);
            if (currentLastPunchDate >= lateWindowStart && currentLastPunchDate < nextStartDate && normalizedCurrent === 'IN') {
              const reason = 'late_punch_in';
              result.skipped++;
              if (result.skippedDetails.length < 500) {
                result.skippedDetails.push({ cvue, reason, lastPunch: currentLastPunch });
              }
              logger.info(`cronNightout: skipped cvue=${cvue} late IN punch at ${currentLastPunch}`);
              continue;
            }
            if (normalizedCurrent !== 'OUT' || currentLastPunchDate < startDate || currentLastPunchDate >= nextStartDate) {
              const reason = normalizedCurrent !== 'OUT' ? `now_IN` : 'lastPunch_outside_window';
              result.skipped++;
              if (result.skippedDetails.length < 500) {
                result.skippedDetails.push({ cvue, reason });
              }
              logger.info(`cronNightout: skipped cvue=${cvue} on re-check: ${reason} (inout='${normalizedCurrent}', lastPunch=${currentLastPunch})`);
              continue;
            }
            // Check if updated recently (not stale)
            const updatedAt = currentStudent.updatedAt;
            if (updatedAt && new Date(updatedAt) > bufferTime) {
              const reason = `recent_update`;
              result.skipped++;
              if (result.skippedDetails.length < 500) {
                result.skippedDetails.push({ cvue, reason, updatedAt: updatedAt.toISOString() });
              }
              logger.info(`cronNightout: skipped cvue=${cvue} recent update at ${updatedAt.toISOString()} (within ${NIGHTOUT_FLAG_BUFFER_MINUTES} min buffer)`);
              continue;
            }
            // Re-check passed: update student with current data and proceed
            student = currentStudent;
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
                logger.warn('cronNightout: Redis processed check failed, continuing without dedupe check', err);
                isMember = false;
              }
            }
            if (isMember) {
              const reason = 'redis_dedup';
              result.duplicates++;
              if (result.skippedDetails.length < 500) {
                result.skippedDetails.push({ cvue, reason });
              }
              logger.info(`cronNightout: duplicate (redis) cvue=${cvue} reason=${reason}`);
              continue;
            }
            // dedupe by checking NightoutLog existence
            let exists = null;
            try {
              // Use window-based dedupe rather than exact timestamp equality
                exists = await NightoutLog.findOne({
                 where: {
                        cvueStudentNumber: cvue,
                        [Op.and]: [
                                sequelize.where(col('Last Punch Date'), { [Op.gte]: startStr }),
                                sequelize.where(col('Last Punch Date'), { [Op.lt]: nextStartStr })
                        ]
                },
                raw: true
                });
            } catch (e) {
              // DB check error: record and skip this student to avoid double-inserts
              result.errors.push(`NightoutLog.findOne failed for CVUE ${cvue}: ${e.message || e}`);
              logger.error('cronNightout: NightoutLog.findOne error for cvue=', cvue, e);
              continue;
            }
            if (exists) {
              try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e) { /* ignore */ }
              const reason = 'nightoutlog_exists';
              result.duplicates++;
              if (result.skippedDetails.length < 500) {
                result.skippedDetails.push({ cvue, reason });
              }
              logger.info(`cronNightout: duplicate (NightoutLog) cvue=${cvue} reason=${reason}`);
              continue;
            }
            // prepare payload
            const payload = {
              cvueStudentNumber: cvue,
              batch: student.Batch || null,
              studentName: student.StudentName || null,
              gender: student.Gender || null,
              emailId: student.EmailID || student['Email ID'] || null,
              rcName: student.RCName || student['RC Name'] || null,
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
              logger.error('cronNightout: DB insert failed for cvue=', cvue, e);
              continue;
            }
            // mark processed in redis
            try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e) { logger.warn('cronNightout: sAdd failed', e); }
            // emit socket event if available
            try {
              const io = getIo();
              io.emit('nightoutFlagged', { cvue, payload, created: createdLog });
            } catch (e) {
              // socket not ready or other problem - not fatal
            }
            result.inserted++;
          } catch (errRow) {
            logger.error('cronNightout: error processing student', errRow);
            result.errors.push(String(errRow));
          }
        } // end for each student in batch
        // progress offset
        offset += students.length;
      } // end while (batches)
    } catch (err) {
      logger.error('cronNightout: main error', err);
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
    logger.info(`cronNightout: saved report to ${filename}`);
  } catch (e) {
    logger.error('cronNightout: failed to write report file', e);
  }
  // For compatibility, return the scanResults
  return scanResults;
}
let monitorRunning = false;
async function startNightoutUpdateMonitor() {
  if (monitorRunning) return;
  monitorRunning = true;
  logger.info(`cronNightout: starting monitor (window=${UPDATE_WINDOW_MINUTES}m, poll=${UPDATE_POLL_SECONDS}s)`);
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
              logger.warn(`cronNightout: failed to remove NightoutLog id=${nlog.id}`, e);
              continue;
            }
            try {
              const io = getIo();
              io.emit('nightoutRemoved', { nightoutId: nlog.id, cvue, previousInOut: prev, action: 'removed' });
            } catch (e) { /* ignore socket errors */ }
            logger.info(`cronNightout: NightoutLog id=${nlog.id} cvue=${cvue} removed (was ${prev})`);
          }
        } catch (inner) {
          logger.error('cronNightout: monitor inner error', inner);
        }
      }
    } catch (err) {
      logger.error('cronNightout: monitor poll error', err);
    }
  }
  // schedule repeated polling
  setInterval(() => {
    pollOnce().catch(e => logger.error('cronNightout: monitor scheduled poll failed', e));
  }, Math.max(5000, UPDATE_POLL_SECONDS * 1000));
}
// start cron schedule & monitor
// NOTE: We force the schedule expression to run at 00:05 AM daily ('5 0 * * *')
// and use an explicit timezone default so it runs at that local midnight regardless of system TZ.
function startNightoutCron(scheduleExpr = FORCED_SCHEDULE_EXPR) {
  logger.info(`cronNightout: scheduling flagged students check with '${scheduleExpr}' (timezone=${DEFAULT_CRON_TZ})`);
  // Schedule repeating job at 00:05 AM (forced schedule expression)
  cron.schedule(scheduleExpr, async () => {
    try {
      const runDate = new Date();
      const previousDay = previousDayDate(runDate);
      const res = await processFlaggedStudentsForDay(previousDay);
      if (process.env.DEBUG === '1') logger.info('cronNightout: scheduled run result', res);
      setTimeout(async () => {
        try {
          // use same offset as main scan for consistency
          const { startStr, nextStartStr, targetDateStr } = istWindowForIstDate(previousDay, WINDOW_START_OFFSET_MINUTES);
          let totalOut = 0;
          try {
            const query = `SELECT COUNT(*) as count FROM \`${StudentData.tableName}\` WHERE \`IN-OUT\` = 'OUT' AND \`Last Punch Date\` >= :startStr AND \`Last Punch Date\` < :nextStartStr`;
            const rows = await sequelize.query(query, {
              replacements: { startStr, nextStartStr },
              type: sequelize.QueryTypes.SELECT
            });
            if (Array.isArray(rows)) {
              totalOut = rows[0] && rows[0].count ? rows[0].count : 0;
            } else if (rows && rows.count !== undefined) {
              totalOut = rows.count;
            }
          } catch (err) {
            logger.error('cronNightout: Failed to fetch total OUT records for final report', err);
          }
          const flaggedCount = await NightoutLog.count({
            where: {
              [Op.and]: [
                sequelize.where(col('Last Punch Date'), { [Op.gte]: startStr }),
                sequelize.where(col('Last Punch Date'), { [Op.lt]: nextStartStr })
              ]
            }
          });
          let report = `Total records with OUT: ${totalOut}\n`;
          report += `First Scan: Students Scanned: ${res[0].checked} batchwise, FLAGGED: ${res[0].inserted}\n`;
          report += `Second Scan: Students Scanned: ${res[1].checked} batchwise, FLAGGED: ${res[1].inserted}\n`;
          report += `Final Flagged after update window: ${flaggedCount}\n`;
          logger.info(`cronNightout: Flagging report for ${targetDateStr}:\n${report}`);
          await sendReportEmail(report, targetDateStr);
        } catch (err) {
          logger.error('cronNightout: delayed report error', err);
        }
      }, UPDATE_WINDOW_MINUTES * 60 * 1000);
    } catch (err) {
      logger.error('cronNightout: scheduled run error', err);
    }
  }, { timezone: DEFAULT_CRON_TZ });
  // start the independent monitor
  startNightoutUpdateMonitor().catch(e => logger.error('cronNightout: failed to start monitor', e));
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
    logger.error('cronNightout: uncaughtException', err);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('cronNightout: unhandledRejection', reason);
  });
  // We pass the forced schedule expression here as well so running directly also uses 00:05 AM.
  const scheduleExpr = FORCED_SCHEDULE_EXPR;
  logger.info(`cronNightout: running as script — starting cron with schedule '${scheduleExpr}' (timezone=${DEFAULT_CRON_TZ})`);
  // Start the cron and monitor (this will also already run the "initial run for yesterday" inside startNightoutCron)
  startNightoutCron(scheduleExpr);
}