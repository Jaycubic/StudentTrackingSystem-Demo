const express = require('express');
const router = express.Router();
const wellbeingFormController = require('../controllers/wellbeingFormController');
const { validateToken } = require('../middleware/auth');

router.post('/submit', validateToken, wellbeingFormController.submitWellbeingForm);

module.exports = router;
