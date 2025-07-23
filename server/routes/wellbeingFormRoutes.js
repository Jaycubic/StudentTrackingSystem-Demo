// routes/wellbeingFormRoutes.js
const express = require('express');
const path    = require('path');
const router  = express.Router();
const ctrl    = require('../controllers/wellbeingFormController');
const { validateToken } = require('../middleware/auth');

// Submit, read, update, delete
router.post('/submit',    validateToken, ctrl.submitWellbeingForm);
router.get('/',           validateToken, ctrl.getAllDeclarations);
router.get('/:id',        validateToken, ctrl.getDeclarationById);
router.put('/:id',        validateToken, ctrl.updateDeclaration);
router.delete('/:id',     validateToken, ctrl.deleteDeclaration);

// Serve supportingDocuments statically
const uploadPath = '/opt/View/StudentTrackingSystem/server/formattachments';
router.use(
  '/attachments',
  // e.g. GET /api/wellbeing-form/attachments/12345-file.pdf
  express.static(uploadPath)
);

module.exports = router;
