// routes/flaggedStudentsRoutes.js
const express = require('express');
const router = express.Router();
const flaggedStudentsController = require('../controllers/flaggedStudentsController');
const { validateToken } = require('../middleware/auth');

router.get('/', validateToken, flaggedStudentsController.getFlaggedStudents);
router.get('/all', validateToken, flaggedStudentsController.getAllFlaggedStudents);
router.put('/:id', validateToken, flaggedStudentsController.updateFlaggedStudent);

module.exports = router;
