const express = require('express');
const router = express.Router();
const pdfController = require('../controllers/pdfController');

// Route to trigger PDF generation
router.post('/generate', pdfController.triggerPDFGeneration);

module.exports = router;
