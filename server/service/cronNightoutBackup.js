// server/service/cronNightoutBackup.js
require('dotenv').config();
const cron = require('node-cron');
const sequelize = require('../config/database');
const NightoutLog = require('../models/NightoutLog'); // existing model (source)
const NightoutLogBackup = require('../models/NightoutLogBackup'); // new model
const logger = require('../utils/logger');

const CRON_EXPR = process.env.NIGHTOUT_BACKUP_CRON_EXPR || '0 23 * * *'; // 23:00 daily
const CRON_TZ = process.env.NODE_CRON_TZ || 'Asia/Kolkata';

async function migrateNightoutLogs() {
  logger.info('cronNightoutBackup: migration started at', new Date().toISOString());
  try {
    // We do an insert of rows that are not already present in backup
    // uniqueness check: (CVUE Student Number + Last Punch Date)
    // Then delete all rows from source to "truncate" it.
    await sequelize.transaction(async (tx) => {
      // Insert rows that don't exist in backup (based on CVUE + Last Punch Date)
      const insertSql = `
        INSERT INTO \`NightoutLogsBackup\`
          (\`CVUE Student Number\`, \`Batch\`, \`Student Name\`, \`Gender\`, \`Email ID\`,
           \`IN-OUT\`, \`Device Name\`, \`DeviceId\`, \`Last Punch Date\`, \`createdAt\`, \`updatedAt\`,
           \`Father Email ID\`, \`Mother Email ID\`)
        SELECT
          n.\`CVUE Student Number\`, n.\`Batch\`, n.\`Student Name\`, n.\`Gender\`, n.\`Email ID\`,
          n.\`IN-OUT\`, n.\`Device Name\`, n.\`DeviceId\`, n.\`Last Punch Date\`, n.\`createdAt\`, n.\`updatedAt\`,
          n.\`Father Email ID\`, n.\`Mother Email ID\`
        FROM \`NightoutLogs\` n
        WHERE NOT EXISTS (
          SELECT 1 FROM \`NightoutLogsBackup\` b
          WHERE b.\`CVUE Student Number\` = n.\`CVUE Student Number\`
            AND (b.\`Last Punch Date\` <=> n.\`Last Punch Date\`)
        );
      `;
      await sequelize.query(insertSql, { transaction: tx });

      // Delete all rows from source table (acts like a truncate but within transaction)
      // Note: TRUNCATE can't be rolled back in many setups, so use DELETE to stay transactional
      await sequelize.query('DELETE FROM `NightoutLogs`', { transaction: tx });
    });

    logger.info('cronNightoutBackup: migration completed successfully at', new Date().toISOString());
  } catch (err) {
    logger.error('cronNightoutBackup: migration failed', err);
    throw err;
  }
}

let scheduledTask = null;
function startNightoutBackupCron(scheduleExpr = CRON_EXPR) {
  if (scheduledTask) {
    logger.info('cronNightoutBackup: cron already started');
    return scheduledTask;
  }

  logger.info(`cronNightoutBackup: scheduling nightly migration '${scheduleExpr}' timezone='${CRON_TZ}'`);
  scheduledTask = cron.schedule(scheduleExpr, async () => {
    try {
      await migrateNightoutLogs();
    } catch (err) {
      logger.error('cronNightoutBackup: scheduled run error', err);
    }
  }, { timezone: CRON_TZ });

  // run immediately once on startup if you want — comment out if not desired
  // migrateNightoutLogs().catch(e => logger.error('cronNightoutBackup: initial run error', e));

  return scheduledTask;
}

module.exports = {
  startNightoutBackupCron,
  migrateNightoutLogs
};
