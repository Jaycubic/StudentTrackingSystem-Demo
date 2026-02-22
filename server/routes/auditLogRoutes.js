const express = require('express');
const router = express.Router();
const auditLogController = require('../controllers/auditLogController');
const { validateToken, requireAdmin } = require('../middleware/auth');

// Only admin should be able to see audit logs
router.get('/', validateToken, requireAdmin, auditLogController.getAuditLogs);

module.exports = router;
