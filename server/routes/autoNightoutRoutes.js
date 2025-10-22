// routes/autoNightoutRoutes.js
const express = require('express');
const router = express.Router();
const autoNightoutController = require('../controllers/autoNightoutController');
const { validateToken } = require('../middleware/auth'); // validate only

// Auto Nightout Switch endpoints
router.get('/switch', validateToken, autoNightoutController.getAutoNightoutSwitch);
router.post('/switch/toggle', validateToken, autoNightoutController.toggleAutoNightoutSwitch);

// Queue stats for monitoring
router.get('/queue/stats', validateToken, autoNightoutController.getQueueStats);

module.exports = router;