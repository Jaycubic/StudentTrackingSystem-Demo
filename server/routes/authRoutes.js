const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { validateToken } = require('../middleware/auth');

// Auth routes
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/verify-code', authController.verifyCode); // Added for code verification
router.post('/resend-verification-code', authController.resendVerificationCode); // Added for resending code
router.post('/logout', validateToken, authController.logout);
router.get('/profile', validateToken, authController.getProfile);

// Add this line to handle Google OAuth callback
router.get('/google/callback', authController.googleCallback);

module.exports = router;
