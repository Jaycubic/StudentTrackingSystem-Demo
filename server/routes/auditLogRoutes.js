const express = require('express');
const router = express.Router();
const auditLogController = require('../controllers/auditLogController');
const { protect, admin } = require('../middleware/authMiddleware');

// Only admin should be able to see audit logs
router.get('/', protect, admin, auditLogController.getAuditLogs);

module.exports = router;
