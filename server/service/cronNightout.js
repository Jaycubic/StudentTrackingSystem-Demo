// server/service/cronNightout.js

// Load env as early as possible so any required modules can use process.env
require('dotenv').config();

const cron = require('node-cron');
const redis = require('redis');
const { Op, fn, col } = require('sequelize');
const NightoutReport = require('../models/NightoutReport');
const StudentData = require('../models/StudentData');
const NightoutLog = require('../models/NightoutLog');
const sequelize = require('../config/database');
const { getIo } = require('../socket'); // safe to call; will throw if socket not init
const dayjs = (() => {
  try { return require('dayjs'); } catch (e) { return null; }
})();

if (dayjs) {
  try {
    const utc = require('dayjs/plugin/utc');
    const timezone = require('dayjs/plugin/timezone');
    dayjs.extend(utc);
    dayjs.extend(timezone);
  } catch (e) {
    // plugins may not be available; we silently continue and will still use dayjs where possible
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
  const lpdDate = dayjs ? dayjs(lastPunchDate).format('YYYY-MM-DD') : new Date(lastPunchDate).toISOString().slice(0, 10);
  return `cvue:${String(cvue)}|lpd:${lpdDate}`;
}

/**
 * Compute the "previous day" (one day minus the provided date) in the configured timezone.
 * If dayjs with timezone is available, we use that to ensure 'yesterday' is computed
 * with respect to DEFAULT_CRON_TZ. Otherwise fall back to local Date arithmetic.
 */
function previousDayDate(reference = new Date()) {
  if (dayjs && dayjs.tz) {
    return dayjs(reference).tz(DEFAULT_CRON_TZ).subtract(1, 'day').startOf('day').toDate();
  }
  // fallback: naive previous local calendar day
  return new Date(reference.getFullYear(), reference.getMonth(), reference.getDate() - 1);
}

async function processFlaggedStudentsForDay(targetDate) {
  const result = { checked: 0, inserted: 0, skipped: 0, duplicates: 0, errors: [], skippedDetails: [] };
  try {
    const targetDateStr = dayjs ? dayjs(targetDate).format('YYYY-MM-DD') : targetDate.toISOString().slice(0, 10);

    // Build the where clause once
    const whereClause = {
      [Op.and]: [
        { INOUT: 'OUT' },
        sequelize.where(fn('DATE', col('Last Punch Date')), targetDateStr)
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

          // Check if has nightout request (any matching CVUE in nightout_report)
          let requestCount = 0;
          try {
            requestCount = await NightoutReport.count({
              where: { cvueStudentNumber: cvue }
            });
          } catch (e) {
            // Counting error should be recorded but not crash whole scan
            result.errors.push(`NightoutReport.count failed for CVUE ${cvue}: ${e.message || e}`);
            console.error('cronNightout: NightoutReport.count error for cvue=', cvue, e);
            continue;
          }

          const hasRequest = requestCount > 0;
          if (hasRequest) {
            const reason = 'existing_nightout_request';
            result.skipped++;
            result.skippedDetails.push({ cvue, reason });
            console.log(`cronNightout: skipped cvue=${cvue} reason=${reason}`);
            continue;
          }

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

  return result;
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

  // initial immediate run
  pollOnce().catch(e => console.error('cronNightout: monitor initial run failed', e));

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

  // Initial run for yesterday (computed in configured timezone)
  try {
    const yesterday = previousDayDate(new Date());
    processFlaggedStudentsForDay(yesterday).then(r => {
      console.log('cronNightout: initial run for yesterday result', r);
    }).catch(e => console.error('cronNightout: initial run for yesterday failed', e));
  } catch (e) {
    console.error('cronNightout: failed to compute initial yesterday date', e);
  }

  // Schedule repeating job at 12:01 AM (forced schedule expression)
  cron.schedule(scheduleExpr, async () => {
    try {
      const runDate = new Date();
      const previousDay = previousDayDate(runDate);
      const res = await processFlaggedStudentsForDay(previousDay);
      if (process.env.DEBUG === '1') console.log('cronNightout: scheduled run result', res);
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

  // Additionally, run an immediate manual run "right now" for both previous day (preserves existing behavior)
  // and also for today so it truly runs immediately when you start the script.
  (async () => {
    try {
      const previousDay = previousDayDate(new Date());
      console.log('cronNightout: manual immediate run for previous day starting...');
      const rPrev = await processFlaggedStudentsForDay(previousDay);
      console.log('cronNightout: manual previous-day run result', rPrev);
    } catch (e) {
      console.error('cronNightout: manual previous-day run failed', e);
    }

    try {
      const today = new Date();
      console.log('cronNightout: manual immediate run for today starting...');
      const rToday = await processFlaggedStudentsForDay(today);
      console.log('cronNightout: manual today run result', rToday);
    } catch (e) {
      console.error('cronNightout: manual today run failed', e);
    }
  })();
}
