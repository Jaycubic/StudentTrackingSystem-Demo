// server/service/cronNightoutDeduplicator.js
// Load env as early as possible so any required modules can use process.env
require('dotenv').config();
const { Op } = require('sequelize');
const NightoutLog = require('../models/NightoutLog');
const sequelize = require('../config/database');
const logger = require('../utils/logger');

let deduplicatorRunning = false;

async function startNightoutDeduplicator() {
  if (deduplicatorRunning) return;
  deduplicatorRunning = true;
  logger.info('cronNightoutDeduplicator: starting deduplicator monitor (poll every 5s)');

  async function pollOnce() {
    if (await NightoutLog.count() === 0) {
      logger.info('cronNightoutDeduplicator: no records in NightoutLogs, resting');
      return;
    }
    try {
      // Find CVUEs with more than one record
      const duplicates = await NightoutLog.findAll({
        attributes: [
          [sequelize.fn('COUNT', sequelize.col('id')), 'count'],
          [sequelize.col('`CVUE Student Number`'), 'cvue']
        ],
        group: ['`CVUE Student Number`'],
        having: sequelize.where(sequelize.fn('COUNT', sequelize.col('id')), Op.gt, 1),
        raw: true
      });

      if (duplicates.length === 0) {
        logger.info('cronNightoutDeduplicator: no duplicates found, resting');
        return;
      }

      logger.info(`cronNightoutDeduplicator: found ${duplicates.length} CVUEs with duplicates`);

      for (const dup of duplicates) {
        const cvue = dup.cvue;
        const count = dup.count;
        logger.info(`cronNightoutDeduplicator: processing duplicates for cvue ${cvue} (count: ${count})`);

        // Fetch all records for this CVUE, ordered by createdAt DESC to keep the most recent
        const records = await NightoutLog.findAll({
          where: { cvueStudentNumber: cvue },
          order: [['createdAt', 'DESC']],
          raw: false  // Need model instances for destroy
        });

        if (records.length > 1) {
          const toKeep = records[0];  // Most recent
          const toDelete = records.slice(1);

          // Use transaction to ensure atomicity
          await sequelize.transaction(async (tx) => {
            for (const rec of toDelete) {
              await rec.destroy({ transaction: tx });
            }
          });

          logger.info(`cronNightoutDeduplicator: removed ${toDelete.length} duplicates for cvue ${cvue}, kept id ${toKeep.id} (createdAt: ${toKeep.createdAt})`);
        }
      }
    } catch (err) {
      logger.error('cronNightoutDeduplicator: poll error', err);
    }
  }

  // Run immediately on start
  await pollOnce();

  // Schedule repeated polling every 5 seconds
  setInterval(() => {
    pollOnce().catch(e => logger.error('cronNightoutDeduplicator: scheduled poll failed', e));
  }, 5000);
}

module.exports = {
  startNightoutDeduplicator
};

// --- Minimal additions below: when this file is run directly, start the deduplicator ---
// These additions only run when executed directly (require.main === module) and do not alter exported behavior.
if (require.main === module) {
  // Global error logging to ensure errors are printed
  process.on('uncaughtException', (err) => {
    logger.error('cronNightoutDeduplicator: uncaughtException', err);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('cronNightoutDeduplicator: unhandledRejection', reason);
  });

  logger.info('cronNightoutDeduplicator: running as script — starting deduplicator');
  // Start the deduplicator (runs immediately and then polls)
  startNightoutDeduplicator().catch(e => logger.error('cronNightoutDeduplicator: failed to start', e));
}