// server/service/cronNightoutReportCleanup.js
require('dotenv').config();
const cron = require('node-cron');
const sequelize = require('../config/database');

// Default cron expression: every 1 minute
const CRON_EXPR = process.env.NIGHTOUT_REPORT_CLEANUP_CRON_EXPR || '*/1 * * * *';
const CRON_TZ = process.env.NODE_CRON_TZ || 'Asia/Kolkata';

// Default retention: delete records older than 2 days (you can override with env)
const DELETE_INTERVAL_DAYS = parseInt(process.env.NIGHTOUT_REPORT_RETENTION_DAYS || '2', 10);

async function cleanupOldNightoutReports() {
  const cutoffSql = `DATE_SUB(CURDATE(), INTERVAL ${DELETE_INTERVAL_DAYS} DAY)`;

  // token: first word, commas removed, trimmed
  // we only call STR_TO_DATE if token matches d/m/yyyy pattern to avoid warnings.
  const tokenExpr = `TRIM(REPLACE(SUBSTRING_INDEX(\`Return Date\`, ' ', 1), ',', ''))`;

  // parsed date expression using IF + REGEXP to avoid STR_TO_DATE warnings on bad formats.
  // Use %e/%c/%Y to accept day/month without leading zeros (e.g. 7/9/2025).
  const parsedDateExpr = `(
    IF(
      ${tokenExpr} REGEXP '^[0-9]{1,2}\\/[0-9]{1,2}\\/[0-9]{4}$',
      STR_TO_DATE(${tokenExpr}, '%e/%c/%Y'),
      NULL
    )
  )`;

  // Condition: parsed date is <= cutoff (NULLs handled separately by update)
  const condition = `(${parsedDateExpr}) <= ${cutoffSql}`;

  console.log(`[cronNightoutReportCleanup] checking deletions at ${new Date().toISOString()} with condition: ${condition}`);

  try {
    await sequelize.transaction(async (tx) => {
      // First, update NULL Return Dates to use Departure Date
      const updateSql = `UPDATE \`nightout_report\` SET \`Return Date\` = \`Departure Date\` WHERE \`Return Date\` IS NULL;`;
      const [updateResult] = await sequelize.query(updateSql, { transaction: tx });
      const updatedCnt = updateResult ? (updateResult.affectedRows || 0) : 0;
      if (updatedCnt > 0) {
        console.log(`[cronNightoutReportCleanup] Updated ${updatedCnt} records with NULL Return Date to use Departure Date.`);
      }

      // Then, count how many will be deleted
      const [countResult] = await sequelize.query(
        `SELECT COUNT(*) AS cnt FROM \`nightout_report\` WHERE ${condition};`,
        { transaction: tx }
      );
      const cnt = (countResult && countResult[0] && countResult[0].cnt) ? parseInt(countResult[0].cnt, 10) : 0;

      if (!cnt || cnt === 0) {
        console.log(`[cronNightoutReportCleanup] No rows to delete after update.`);
        return;
      }

      console.log(`[cronNightoutReportCleanup] will delete ${cnt} rows — archiving then removing`);

      const insertSql = `
        INSERT INTO \`nightout_report_archive\` (
          \`Case Number\`, \`Student Batch\`, \`Contact Name\`, \`Contact: Email\`,
          \`CVUE Student Number\`, \`Departure Date\`, \`Return Date\`,
          \`Purpose Of The Visit\`, \`RC Email\`, \`Date/Time Opened\`, deletedAt
        )
        SELECT
          \`Case Number\`, \`Student Batch\`, \`Contact Name\`, \`Contact: Email\`,
          \`CVUE Student Number\`, \`Departure Date\`, \`Return Date\`,
          \`Purpose Of The Visit\`, \`RC Email\`, \`Date/Time Opened\`, NOW()
        FROM \`nightout_report\`
        WHERE ${condition};
      `;
      await sequelize.query(insertSql, { transaction: tx });

      const deleteSql = `DELETE FROM \`nightout_report\` WHERE ${condition};`;
      await sequelize.query(deleteSql, { transaction: tx });

      console.log(`[cronNightoutReportCleanup] archived and deleted ${cnt} rows (transaction committed).`);
    });

  } catch (err) {
    console.error('[cronNightoutReportCleanup] error during cleanup', err);
  }
}

let scheduledTask = null;
function startNightoutReportCleanup(scheduleExpr = CRON_EXPR) {
  if (scheduledTask) {
    console.log('cronNightoutReportCleanup: already started');
    return scheduledTask;
  }

  console.log(`cronNightoutReportCleanup: scheduling cleanup '${scheduleExpr}' timezone='${CRON_TZ}' (retentionDays=${DELETE_INTERVAL_DAYS})`);
  scheduledTask = cron.schedule(scheduleExpr, async () => {
    try {
      await cleanupOldNightoutReports();
    } catch (err) {
      console.error('cronNightoutReportCleanup: scheduled run error', err);
    }
  }, { timezone: CRON_TZ });

  return scheduledTask;
}

module.exports = {
  startNightoutReportCleanup,
  cleanupOldNightoutReports
};
