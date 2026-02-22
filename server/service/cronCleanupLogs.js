const cron = require('node-cron');
const AuditLog = require('../models/AuditLog');
const { Op } = require('sequelize');
const logger = require('../utils/logger');

const startAuditLogCleanupCron = () => {
    // Run every day at midnight
    cron.schedule('0 0 * * *', async () => {
        try {
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

            const result = await AuditLog.destroy({
                where: {
                    createdAt: {
                        [Op.lt]: sevenDaysAgo
                    }
                }
            });

            logger.info(`Cleaned up ${result} audit logs older than 7 days.`);
        } catch (error) {
            logger.error('Error cleaning up audit logs:', error);
        }
    });

    logger.info('Audit log cleanup cron job scheduled (daily at midnight).');
};

module.exports = startAuditLogCleanupCron;
