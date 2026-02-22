const AuditLog = require('../models/AuditLog');
const { Op } = require('sequelize');
const logger = require('../utils/logger');

const logAction = async (userData, action, targetTable, recordId, details = null) => {
    try {
        await AuditLog.create({
            userName: userData.username || userData.name || 'Unknown',
            userRole: userData.role || 'Unknown',
            userEmail: userData.email || 'Unknown',
            action,
            targetTable,
            recordId: recordId.toString(),
            details
        });
    } catch (error) {
        logger.error('Error creating audit log:', error);
    }
};

const getAuditLogs = async (req, res) => {
    try {
        const { search, role, fromDate, toDate, page = 1, limit = 50 } = req.query;
        const offset = (page - 1) * limit;

        const where = {};

        if (search) {
            where[Op.or] = [
                { userName: { [Op.like]: `%${search}%` } },
                { recordId: { [Op.like]: `%${search}%` } },
                { userEmail: { [Op.like]: `%${search}%` } }
            ];
        }

        if (role) {
            where[userRole] = role;
        }

        if (fromDate || toDate) {
            where.createdAt = {};
            if (fromDate) where.createdAt[Op.gte] = new Date(fromDate);
            if (toDate) {
                const end = new Date(toDate);
                end.setHours(23, 59, 59, 999);
                where.createdAt[Op.lte] = end;
            }
        }

        const { count, rows } = await AuditLog.findAndCountAll({
            where,
            order: [['createdAt', 'DESC']],
            limit: parseInt(limit),
            offset: parseInt(offset)
        });

        res.json({
            logs: rows,
            total: count,
            totalPages: Math.ceil(count / limit),
            currentPage: parseInt(page)
        });
    } catch (error) {
        logger.error('Error fetching audit logs:', error);
        res.status(500).json({ message: 'Error fetching audit logs', error: error.message });
    }
};

module.exports = {
    logAction,
    getAuditLogs
};
