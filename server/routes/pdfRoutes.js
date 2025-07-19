const express = require('express');
const router = express.Router();
const pdfController = require('../controllers/pdfController');
const { validateToken } = require('../middleware/auth'); // Import validateToken middleware

// Add validateToken middleware to the /generate route
router.post('/generate', validateToken, pdfController.triggerPDFGeneration);

module.exports = router;
