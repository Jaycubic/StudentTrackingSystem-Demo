// server/service/cronNightout.js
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

require('dotenv').config();

const REDIS_URL = `redis://${process.env.REDIS_HOST || '127.0.0.1'}:${process.env.REDIS_PORT || 6379}`;
const REDIS_PASS = process.env.REDIS_PASSWORD || undefined;
const REDIS_PROCESSED_SET = 'nightout:processed';

const redisClient = redis.createClient({ url: REDIS_URL, password: REDIS_PASS || undefined });
redisClient.on('error', (err) => console.error('cronNightout: Redis error', err));
redisClient.connect().catch((e) => console.warn('cronNightout: Failed to connect to redis at startup', e));

const UPDATE_WINDOW_MINUTES = parseInt(process.env.NIGHTOUT_UPDATE_WINDOW_MINUTES || '10', 10);
const UPDATE_POLL_SECONDS = parseInt(process.env.NIGHTOUT_UPDATE_POLL_SECONDS || '30', 10);

function processedKeyForStudent(cvue, lastPunchDate) {
  const lpdDate = dayjs ? dayjs(lastPunchDate).format('YYYY-MM-DD') : new Date(lastPunchDate).toISOString().slice(0, 10);
  return `cvue:${String(cvue)}|lpd:${lpdDate}`;
}

async function processFlaggedStudentsForDay(targetDate) {
  const result = { checked: 0, inserted: 0, skipped: 0, duplicates: 0, errors: [] };
  try {
    const targetDateStr = dayjs ? dayjs(targetDate).format('YYYY-MM-DD') : targetDate.toISOString().slice(0, 10);

    const students = await StudentData.findAll({
      where: {
        [Op.and]: [
          { INOUT: 'OUT' },
          sequelize.where(fn('DATE', col('Last Punch Date')), targetDateStr)
        ]
      },
      raw: true
    });

    if (!Array.isArray(students) || students.length === 0) {
      return result;
    }

    for (const student of students) {
      try {
        result.checked++;
        const cvue = student.StudentCvueNo;
        if (!cvue) {
          result.errors.push(`Missing CVUE for student ${student.StudentName || '(no-name)'}`);
          continue;
        }

        // Normalize IN-OUT
        const inoutVal = student.INOUT || student['IN-OUT'] || null;
        const normalized = (typeof inoutVal === 'string') ? inoutVal.trim().toUpperCase() : (inoutVal || '');
        if (normalized !== 'OUT') {
          result.skipped++;
          continue;
        }

        // Check if has nightout request (any matching CVUE in nightout_report)
        const requestCount = await NightoutReport.count({
          where: { cvueStudentNumber: cvue }
        });
        const hasRequest = requestCount > 0;
        if (hasRequest) {
          result.skipped++;
          continue;
        }

        const pkey = processedKeyForStudent(cvue, student.LastPunchDate);

        // Check dedupe set
        let isMember = false;
        try {
          isMember = await redisClient.sIsMember ? await redisClient.sIsMember(REDIS_PROCESSED_SET, pkey) : (await redisClient.sMembers(REDIS_PROCESSED_SET)).includes(pkey);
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
          result.duplicates++;
          continue;
        }

        // dedupe by checking NightoutLog existence
        let exists = await NightoutLog.findOne({
          where: {
            cvueStudentNumber: cvue,
            lastPunchDate: student.LastPunchDate
          },
          raw: true
        });

        if (exists) {
          try { await redisClient.sAdd(REDIS_PROCESSED_SET, pkey); } catch(e){}
          result.duplicates++;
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
          continue;
        }

        // mark processed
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
    } // end for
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
                nlog.inOut = 'IN';
                await nlog.save({ transaction: tx });
              });
            } catch (e) {
              console.warn(`cronNightout: failed to update NightoutLog id=${nlog.id} to IN`, e);
              continue;
            }

            try {
              const io = getIo();
              io.emit('nightoutUpdated', { nightoutId: nlog.id, cvue, previousInOut: prev, newInOut: 'IN' });
            } catch (e) { /* ignore socket errors */ }

            console.log(`cronNightout: NightoutLog id=${nlog.id} cvue=${cvue} updated ${prev} -> IN`);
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
function startNightoutCron(scheduleExpr = process.env.CRON_SCHEDULE_EXPR || '1 0 * * *') {
  console.log(`cronNightout: scheduling flagged students check with '${scheduleExpr}'`);

  // Initial run for yesterday
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  processFlaggedStudentsForDay(yesterday).then(r => {
    console.log('cronNightout: initial run for yesterday result', r);
  }).catch(e => console.error('cronNightout: initial run for yesterday failed', e));

  // Schedule repeating job at 12:01 AM
  cron.schedule(scheduleExpr, async () => {
    try {
      const runDate = new Date();
      const previousDay = new Date(runDate.getFullYear(), runDate.getMonth(), runDate.getDate() - 1);
      const res = await processFlaggedStudentsForDay(previousDay);
      if (process.env.DEBUG === '1') console.log('cronNightout: scheduled run result', res);
    } catch (err) {
      console.error('cronNightout: scheduled run error', err);
    }
  }, { timezone: process.env.NODE_CRON_TZ || undefined });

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
