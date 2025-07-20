const express = require('express');
const router = express.Router();
const queueDashboardController = require('../controllers/queueDashboardController');
const { validateToken } = require('../middleware/auth');

router.post('/', validateToken, queueDashboardController.createQueue);
router.get('/waiting', validateToken, queueDashboardController.getWaitingQueues);
router.get('/active', validateToken, queueDashboardController.getActiveQueues);
router.get('/completed', validateToken, queueDashboardController.getCompletedQueues);
router.put('/:id/on', validateToken, queueDashboardController.setQueueOn);
router.put('/:id/off', validateToken, queueDashboardController.setQueueOff);
router.delete('/:id', validateToken, queueDashboardController.deleteQueue);

module.exports = router;
