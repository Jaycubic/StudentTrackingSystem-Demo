// server/service/cronEmailScheduler.js
// This separate cron file handles scheduling for email processing.
// Run this file independently (e.g., via PM2: pm2 start cronEmailScheduler.js --name email-scheduler)
// It requires the controller to set up the queue and processors first.

require('dotenv').config();
const cron = require('node-cron');
const autoNightoutController = require('../controllers/autoNightoutController'); // Sets up queue, processors, etc.
const { enqueuePending } = autoNightoutController;
const { getIo } = require('../socket');
const AutoNightoutSwitch = require('../models/AutoNightoutSwitch');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
dayjs.extend(utc);
dayjs.extend(timezone);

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
        FROM \`nightout_logs\` nl
        LEFT JOIN \`email_logs\` el ON el.nightout_log_id = nl.id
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
        FROM \`email_logs\` el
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
      FROM \`email_logs\` el
      WHERE el.sent_at > :checkWindow
        AND el.success = 0
        AND el.error_message LIKE '%(permanent)%'
    `, { replacements: { checkWindow }, type: QueryTypes.SELECT });
    permanentFailures.forEach(f => notifyUserOnPermanentFailure(f.nightout_log_id, f.errorMessage));
  } catch (err) {
    console.error('Checker error:', err);
    io.emit('autoNightoutError', { message: 'Checker failed', error: err.message });
  }
}, { timezone: 'Asia/Kolkata' });

// Daily Auto-Trigger Cron (the "boss" scheduler - runs at 00:15 IST)
// Cron: '15 0 * * *' (00:15 IST)
cron.schedule('15 0 * * *', async () => {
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
}, { timezone: 'Asia/Kolkata' });

// Initialize on module load: Trigger immediate if switch ON
(async () => {
  try {
    let switchData = await AutoNightoutSwitch.findOne({ where: { id: 1 } });
    if (!switchData) {
      switchData = await AutoNightoutSwitch.create({ id: 1, description: 'Automatic Nightout', status: 0 });
    }
    if (switchData.status === 1) {
      console.log('AutoNightoutSwitch is ON at startup, triggering immediate batch for today...');
      const now = dayjs().tz('Asia/Kolkata');
      const nightoutDate = now.subtract(1, 'day').format('YYYY-MM-DD');
      const count = await enqueuePending(nightoutDate);
      const io = getIo();
      const reportDelay = count > 0 ? 3600000 : 0;
      await emailQueue.add('sendReport', { date: nightoutDate }, { delay: reportDelay });
      if (count === 0) {
        io.emit('autoNightoutFinished', { count: 0, date: nightoutDate });
      } else {
        io.emit('autoNightoutStarted', { count, date: nightoutDate });
      }
      console.log(`Startup triggered ${count} jobs for ${nightoutDate}`);
    } else {
      console.log('AutoNightoutSwitch is OFF at startup, no immediate trigger');
    }
  } catch (err) {
    console.error('Startup init error:', err);
  }
})();