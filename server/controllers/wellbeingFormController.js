// controllers/wellbeingFormController.js

const WellbeingDeclaration = require('../models/WellbeingDeclaration');
const { Queue }       = require('../models');
const jwt             = require('jsonwebtoken');
const multer          = require('multer');
const path            = require('path');
const fs              = require('fs');
require('dotenv').config();

let io;

exports.setIo = (socketIo) => {
  io = socketIo;
};

// Configure Multer storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = '/opt/View/StudentTrackingSystem/server/formattachments';
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `${uniqueSuffix}-${file.originalname}`);
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const filetypes = /pdf|jpg|jpeg|png/;
    const extname   = filetypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype  = filetypes.test(file.mimetype);
    if (extname && mimetype) {
      return cb(null, true);
    }
    cb(new Error('Only PDF, JPG, JPEG, and PNG files are allowed'));
  },
}).array('supportingDocuments', 5);

exports.submitWellbeingForm = async (req, res) => {
  try {
    upload(req, res, async (err) => {
      if (err) {
        const msg = err instanceof multer.MulterError
          ? `File upload error: ${err.message}`
          : err.message;
        return res.status(400).json({ message: msg });
      }

      const token = req.headers.authorization?.split(' ')[1];
      if (!token) {
        return res.status(401).json({ message: 'Token is required' });
      }

      let decoded;
      try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
      } catch {
        return res.status(401).json({ message: 'Invalid or expired token' });
      }

      const formData = req.body;
      const files    = req.files || [];

      // Required‐fields validation (parentContact removed)
      const requiredFields = [
        'studentId', 'fullName', 'email', 'program',
        'parentName', 'parentEmail', 'signature'
      ];
      for (const field of requiredFields) {
        if (!formData[field] || formData[field].trim() === '') {
          return res.status(400).json({ message: `${field} is required` });
        }
      }

      // Email validations
      if (!/\S+@\S+\.\S+/.test(formData.email)) {
        return res.status(400).json({ message: 'Invalid email format' });
      }
      if (!/\S+@\S+\.\S+/.test(formData.parentEmail)) {
        return res.status(400).json({ message: 'Invalid parent email format' });
      }

      // ✔️ parentContact no longer validated here

      const submissionId = `WD${Date.now().toString().slice(-6)}`;
      const supportingDocuments = files.map(f => f.filename).join(',');

      // **CREATE** the record
      const declaration = await WellbeingDeclaration.create({
        studentId:                   formData.studentId,
        fullName:                    formData.fullName,
        email:                       formData.email,
        program:                     formData.program,
        psychologicalConcerns_yes:   formData.psychologicalConcerns_yes === 'true',
        psychologicalConcerns_no:    formData.psychologicalConcerns_no === 'true',
        consultedPsychotherapist_yes:formData.consultedPsychotherapist_yes === 'true',
        consultedPsychotherapist_no: formData.consultedPsychotherapist_no === 'true',
        currentTreatment_yes:        formData.currentTreatment_yes === 'true',
        currentTreatment_no:         formData.currentTreatment_no === 'true',
        wantsCounsellingServices_yes:formData.wantsCounsellingServices_yes === 'true',
        wantsCounsellingServices_no: formData.wantsCounsellingServices_no === 'true',
        learningChallenges_yes:      formData.learningChallenges_yes === 'true',
        learningChallenges_no:       formData.learningChallenges_no === 'true',
        parentName:                  formData.parentName,
        parentContact:               formData.parentContact, // still saved, but no validation
        parentEmail:                 formData.parentEmail,
        signature:                   formData.signature,
        supportingDocuments,
        submissionId
      }, { performedBy: formData.studentId });

      // Flip queue OFF
      const queue = await Queue.findOne({
        where: { EmployeeId: formData.studentId, status: 'ON' }
      });
      if (queue) {
        await queue.update({ status: 'OFF', CounterId: null });
        io?.emit('queueUpdate', queue);
      }

      res.status(201).json({
        message: 'Form submitted successfully',
        submissionId
      });
    });
  } catch (error) {
    console.error('Form submission error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};
