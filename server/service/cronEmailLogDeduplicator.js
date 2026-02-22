// server/service/cronEmailLogDeduplicator.js
// Load env as early as possible so any required modules can use process.env
require('dotenv').config();
const { Op } = require('sequelize');
const EmailLog = require('../models/EmailLog');
const sequelize = require('../config/database');
const logger = require('../utils/logger');

let deduplicatorRunning = false;

async function startEmailLogDeduplicator() {
  if (deduplicatorRunning) return;
  deduplicatorRunning = true;
  logger.info('cronEmailLogDeduplicator: starting deduplicator monitor (poll every 5s)');
  
  let isPolling = false;
  async function pollOnce() {
    if (isPolling) return;
    isPolling = true;
    try {
      if (await EmailLog.count() === 0) {
        logger.info('cronEmailLogDeduplicator: no records in EmailLogs, resting');
        return;
      }
      // Find CVUE + sent_at groups with more than one record
      const duplicates = await EmailLog.findAll({
        attributes: [
          [sequelize.fn('COUNT', sequelize.col('id')), 'count'],
          [sequelize.col('cvue'), 'cvue'],
          [sequelize.col('`sent_at`'), 'sentAt']
        ],
        group: ['cvue', '`sent_at`'],
        having: sequelize.where(sequelize.fn('COUNT', sequelize.col('id')), Op.gt, 1),
        raw: true
      });

      if (duplicates.length === 0) {
        logger.info('cronEmailLogDeduplicator: no duplicates found, resting');
        return;
      }

      logger.info(`cronEmailLogDeduplicator: found ${duplicates.length} CVUE+sent_at groups with duplicates`);

      for (const dup of duplicates) {
        const cvue = dup.cvue;
        const sentAt = dup.sentAt;
        const count = dup.count;
        logger.info(`cronEmailLogDeduplicator: processing duplicates for cvue ${cvue} sentAt ${sentAt} (count: ${count})`);

        // Fetch all records for this CVUE + sentAt, ordered by id DESC to keep the highest id
        const records = await EmailLog.findAll({
          where: { cvue: cvue, sentAt: sentAt },
          order: [['id', 'DESC']],
          raw: false  // Need model instances for destroy
        });

        if (records.length > 1) {
          const toKeep = records[0];  // Highest id
          const toDelete = records.slice(1);

          // Use transaction to ensure atomicity
          await sequelize.transaction(async (tx) => {
            for (const rec of toDelete) {
              await rec.destroy({ transaction: tx });
            }
          });

          logger.info(`cronEmailLogDeduplicator: removed ${toDelete.length} duplicates for cvue ${cvue} sentAt ${sentAt}, kept id ${toKeep.id}`);
        }
      }
    } catch (err) {
      logger.error('cronEmailLogDeduplicator: poll error', err);
    } finally {
        isPolling = false;
    }
  }

  // Run immediately on start
  await pollOnce();

  // Schedule repeated polling every 5 seconds
  setInterval(() => {
    pollOnce().catch(e => logger.error('cronEmailLogDeduplicator: scheduled poll failed', e));
  }, 5000);
}

module.exports = {
  startEmailLogDeduplicator
};

// --- Minimal additions below: when this file is run directly, start the deduplicator ---
// These additions only run when executed directly (require.main === module) and do not alter exported behavior.
if (require.main === module) {
  // Global error logging to ensure errors are printed
  process.on('uncaughtException', (err) => {
    logger.error('cronEmailLogDeduplicator: uncaughtException', err);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('cronEmailLogDeduplicator: unhandledRejection', reason);
  });

  logger.info('cronEmailLogDeduplicator: running as script — starting deduplicator');
  // Start the deduplicator (runs immediately and then polls)
  startEmailLogDeduplicator().catch(e => logger.error('cronEmailLogDeduplicator: failed to start', e));
}