// server/service/cronNightoutVerifier.js

// Load env as early as possible so any required modules can use process.env
require('dotenv').config();

const cron = require('node-cron');
const { Op, col } = require('sequelize');
const StudentData = require('../models/StudentData');
const NightoutLog = require('../models/NightoutLog');
const sequelize = require('../config/database');
const { getIo } = require('../socket'); // safe to call; will throw if socket not init
const logger = require('../utils/logger');
const dayjs = (() => {
  try { return require('dayjs'); } catch (e) { return null; }
})();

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

// NOTE: default cron timezone (used for computing "yesterday" correctly)
const DEFAULT_CRON_TZ = process.env.NODE_CRON_TZ || 'Asia/Kolkata';

const NIGHTOUT_LATE_PUNCH_WINDOW_MINUTES = parseInt(process.env.NIGHTOUT_LATE_PUNCH_WINDOW_MINUTES || '60', 10);

const VERIFIER_SCHEDULE_EXPR = '0-9 0 * * *'; // Every minute from 00:00 to 00:09 IST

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
      logger.warn('cronNightoutVerifier: previousDayDate dayjs.tz failed, falling back to server-local calc', e);
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    }
  }

  // Fallback: server local clock. Use server's current local date and subtract one calendar day.
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
}

/**
 * Always attempt to fetch authoritative IST date from worldtimeapi.org and use that
 * to derive the "previous day" label. This avoids relying on caller-supplied Dates
 * which may have been constructed in UTC and cause off-by-one errors.
 */
async function getTargetDateLabel() {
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

  return targetLabel;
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

async function verifyNightoutLogsForDay() {
  try {
    const targetLabel = await getTargetDateLabel();
    const { startStr, nextStartStr, targetDateStr } = istWindowForIstDate(targetLabel, 0);
    const startDate = new Date(startStr);
    const nextStartDate = new Date(nextStartStr);

    // Late window: 23:00 to 23:59 (or whatever the config is, e.g., 60 min before midnight)
    const lateWindowStart = new Date(nextStartDate.getTime() - NIGHTOUT_LATE_PUNCH_WINDOW_MINUTES * 60 * 1000);

    // Find all NightoutLogs created today (after midnight) and for the target window
    const todayMidnight = new Date();
    todayMidnight.setHours(0, 0, 0, 0);
    const candidates = await NightoutLog.findAll({
      where: {
        createdAt: { [Op.gte]: todayMidnight },
        [Op.and]: [
          sequelize.where(col('Last Punch Date'), { [Op.gte]: startStr }),
          sequelize.where(col('Last Punch Date'), { [Op.lt]: nextStartStr })
        ]
      },
      raw: false
    });

    if (!Array.isArray(candidates) || candidates.length === 0) {
      logger.info(`cronNightoutVerifier: No candidates to verify for ${targetDateStr}`);
      return;
    }

    let removedCount = 0;
    for (const nlog of candidates) {
      try {
        const cvue = nlog.cvueStudentNumber || nlog['CVUE Student Number'] || null;
        if (!cvue) {
          logger.warn(`cronNightoutVerifier: Skipping log ${nlog.id} with missing CVUE`);
          continue;
        }

        const student = await StudentData.findOne({ where: { StudentCvueNo: cvue }, raw: true });
        if (!student) {
          logger.warn(`cronNightoutVerifier: No student found for CVUE ${cvue}, skipping log ${nlog.id}`);
          continue;
        }

        const currentInoutVal = student.INOUT || student['IN-OUT'] || null;
        const normalizedCurrent = (typeof currentInoutVal === 'string') ? currentInoutVal.trim().toUpperCase() : (currentInoutVal || '');

        const currentLastPunch = student.LastPunchDate || student['Last Punch Date'] || null;
        if (!currentLastPunch) {
          logger.warn(`cronNightoutVerifier: No LastPunchDate for CVUE ${cvue}, skipping log ${nlog.id}`);
          continue;
        }

        const punchDate = new Date(currentLastPunch);

        // Condition: If punch is in late night window and status is IN (student was present before midnight), delete
        if (punchDate >= lateWindowStart && punchDate < nextStartDate && normalizedCurrent === 'IN') {
          // Condition 1: DELETE the NightoutLog (false positive due to late punch)
          await sequelize.transaction(async (tx) => {
            await nlog.destroy({ transaction: tx });
          });

          // Emit socket event
          try {
            const io = getIo();
            io.emit('nightoutRemoved', { 
              nightoutId: nlog.id, 
              cvue, 
              previousInOut: nlog.inOut || nlog['IN-OUT'] || 'OUT',
              action: 'late_punch_recovery' 
            });
          } catch (e) {
            // socket not ready or other problem - not fatal
          }

          removedCount++;
          logger.info(`cronNightoutVerifier: Removed false positive log ${nlog.id} for CVUE ${cvue} (late IN punch at ${currentLastPunch} in window ${lateWindowStart.toISOString()} to ${nextStartDate.toISOString()})`);
        } else {
          // Conditions 2 & 3: KEEP the log (punch after midnight or earlier in day or not IN)
          logger.info(`cronNightoutVerifier: Kept log ${nlog.id} for CVUE ${cvue} (punch at ${currentLastPunch} outside late window or status not IN: ${normalizedCurrent})`);
        }
      } catch (inner) {
        logger.error(`cronNightoutVerifier: Error processing log ${nlog.id}`, inner);
      }
    }

    logger.info(`cronNightoutVerifier: Verification complete for ${targetDateStr}. Removed ${removedCount} false positives out of ${candidates.length} candidates.`);
  } catch (err) {
    logger.error('cronNightoutVerifier: Job error', err);
  }
}

function startNightoutVerifierCron(scheduleExpr = VERIFIER_SCHEDULE_EXPR) {
  logger.info(`cronNightoutVerifier: scheduling verifier job every minute from 00:00-00:09 with '${scheduleExpr}' (timezone=${DEFAULT_CRON_TZ})`);

  // Schedule repeating job every minute from 00:00 to 00:09
  cron.schedule(scheduleExpr, async () => {
    await verifyNightoutLogsForDay();
  }, { timezone: DEFAULT_CRON_TZ });

  return {
    runNow: verifyNightoutLogsForDay
  };
}

module.exports = {
  startNightoutVerifierCron,
  verifyNightoutLogsForDay
};

// --- Minimal additions below: when this file is run directly, start the cron and run immediately ---
// These additions only run when executed directly (require.main === module) and do not alter exported behavior.

if (require.main === module) {
  // Global error logging to ensure errors are printed
  process.on('uncaughtException', (err) => {
    logger.error('cronNightoutVerifier: uncaughtException', err);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('cronNightoutVerifier: unhandledRejection', reason);
  });

  // We pass the schedule expression here as well so running directly also uses 00:00-00:09.
  const scheduleExpr = VERIFIER_SCHEDULE_EXPR;
  logger.info(`cronNightoutVerifier: running as script — starting cron with schedule '${scheduleExpr}' (timezone=${DEFAULT_CRON_TZ})`);

  // Start the cron (this will run the job immediately if within schedule, but for testing, call runNow)
  startNightoutVerifierCron(scheduleExpr);
  verifyNightoutLogsForDay(); // Run once immediately for testing
}