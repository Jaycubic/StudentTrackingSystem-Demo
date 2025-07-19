const express = require('express');
const router = express.Router();

const {
  saveLegalDocument,
  getLegalDocuments,
  getLegalDocumentById,
  updateLegalDocument,
  deleteLegalDocument
} = require('../controllers/LegalDocumentController');

router.post('/legal-documents', saveLegalDocument);
router.get('/legal-documents', getLegalDocuments);
router.get('/legal-documents/:id', getLegalDocumentById);
router.patch('/legal-documents/:id', updateLegalDocument);
router.delete('/legal-documents/:id', deleteLegalDocument);

module.exports = router;
