const express = require('express');
const router = express.Router();
const certificatesController = require('../controllers/certificatesController');
const { validateToken, requireAdmin } = require('../middleware/auth');

// Upload route (admin)
router.post('/upload', validateToken, requireAdmin, certificatesController.uploadStudentCertificates);

// Generate route (admin)
router.post('/generate', validateToken, requireAdmin, certificatesController.triggerCertificateGeneration);

// Get certificates (paginated, query: ?page=1&search=foo) — authenticated users
router.get('/', validateToken, requireAdmin, certificatesController.getCertificates);

// Get total count (query: ?search=foo) — authenticated users
router.get('/count', validateToken, requireAdmin, certificatesController.getTotalCount);

module.exports = router;
