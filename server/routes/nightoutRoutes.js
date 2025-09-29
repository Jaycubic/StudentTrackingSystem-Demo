// routes/nightoutRoutes.js
const express = require('express');
const router = express.Router();
const nightoutController = require('../controllers/nightoutController');
const { validateToken } = require('../middleware/auth'); // validate only

// List NightoutLog entries for UI
router.get('/logs', validateToken, nightoutController.getNightoutLogs);

// Enqueue emails to be sent for provided NightoutLog ids
router.post('/send-emails', validateToken, nightoutController.enqueueSendEmails);

// Export email logs as Excel for the current night's process
router.get('/email-logs-export', validateToken, nightoutController.exportEmailLogs);

module.exports = router;
