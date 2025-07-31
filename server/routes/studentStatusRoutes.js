const express = require('express');
const router = express.Router();
const studentStatusController = require('../controllers/studentStatusController');
const { validateToken } = require('../middleware/auth');

router.get('/', validateToken, studentStatusController.getStudentStatusData);

module.exports = router;
