// routes/nightoutRoutes.js
const express = require('express');
const router = express.Router();
const nightoutController = require('../controllers/nightoutController');
const { validateToken } = require('../middleware/auth'); // validate only


// Trigger scanning & flagging now (manual)
router.post('/process-now', validateToken, async (req, res) => {
  return nightoutController.processNightoutReports(req, res);
});

// List NightoutLog entries for UI
router.get('/logs', validateToken, nightoutController.getNightoutLogs);

// Enqueue emails to be sent for provided NightoutLog ids
router.post('/send-emails', validateToken, nightoutController.enqueueSendEmails);

module.exports = router;
