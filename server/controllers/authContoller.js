// controllers/authController.js
const { User, Role, Setting, RoleSetting } = require('../models');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { google } = require('googleapis');
const nodemailer = require('nodemailer');
const speakeasy = require('speakeasy');
const crypto = require('crypto');
const CryptoJS = require('crypto-js');
const redis = require('redis');
require('dotenv').config();

// Redis client setup
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});
redisClient.connect().catch(console.error);

// Google OAuth2 setup
const oAuth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI
);

// Nodemailer transporter setup
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

// Generate alphanumeric verification code
const generateVerificationCode = (length = 6) => {
  let result = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    result += characters[bytes[i] % characters.length];
  }
  return result;
};

// Send verification email
const sendVerificationEmail = async (email, code) => {
  try {
    await transporter.sendMail({
      from: `"FLAME STS" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: 'Your Verification Code',
      html: `
        <h2>FLAME STS Verification Code</h2>
        <p>Your verification code is: <strong>${code}</strong></p>
        <p>This code will expire in 10 minutes.</p>
        <p>If you did not request this, please ignore this email.</p>
      `,
    });
    return true;
  } catch (error) {
    console.error('❌ Email sending error:', error);
    return false;
  }
};

// Generate 2FA secret
const generate2FASecret = () => {
  return speakeasy.generateSecret({ length: 20 });
};

// Fetch 2FA setting from RoleSetting based on role_id
const get2FASettingForRole = async (roleId) => {
  const setting = await RoleSetting.findOne({
    where: {
      role_id: roleId,
      setting_key: '2fa_enabled'
    }
  });
  return setting ? setting.setting_value === 'true' : false;
};

// Verify 2FA code
const verify2FACode = (secret, code) => {
  return speakeasy.totp.verify({
    secret: secret.base32,
    encoding: 'base32',
    token: code,
    window: 1,
  });
};

// --- Helpers for fingerprinting and normalization ---
const normalizeDeviceId = (deviceId) => {
  return (deviceId || 'unknown').toString().trim().toLowerCase();
};

const getFingerprintHash = (deviceId, salt) => {
  const normalized = normalizeDeviceId(deviceId);
  const raw = `${normalized}|${salt}`;
  return CryptoJS.SHA256(raw).toString();
};

// Generate encrypted access JWT with fingerprint and expiration
const generateEncryptedAccessToken = (user, req) => {
  // Prefer header 'x-device-id', fall back to body.deviceId
  const rawDeviceId = req.headers['x-device-id'] || req.body.deviceId || 'unknown';
  const deviceId = normalizeDeviceId(rawDeviceId);
  const fingerprintHash = getFingerprintHash(deviceId, user.id.toString());
  const payload = {
    userId: user.id,
    role: user.Role.name,
    fpHash: fingerprintHash,   // legacy / additional check
    device: deviceId           // explicit device id (preferred)
  };
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '45m' });
  const decoded = jwt.decode(token);
  const exp = decoded.exp;
  if (!process.env.TOKEN_ENCRYPTION_KEY) {
    throw new Error('TOKEN_ENCRYPTION_KEY is not set');
  }
  const encryptedToken = CryptoJS.AES.encrypt(token, process.env.TOKEN_ENCRYPTION_KEY).toString();
  return { encryptedToken, exp, fingerprintHash, deviceId };
};

// Generate refresh token
const generateRefreshToken = () => {
  return crypto.randomBytes(64).toString('hex');
};

// Define roles that require Google Sign-In
const googleSignInRoles = ['RC'];

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCK_TIME = 7200; // 2 hours in seconds
const MAX_VERIFY_ATTEMPTS = 5;
const VERIFY_LOCK_TIME = 7200; // 2 hours
const MAX_2FA_ATTEMPTS = 5;
const _2FA_LOCK_TIME = 7200; // 2 hours

const authController = {
  async register(req, res) {
    try {
      const { username, email, password } = req.body;
      if (!username || !email || !password) {
        return res.status(400).json({ message: 'All fields are required' });
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        return res.status(400).json({ message: 'Invalid email format' });
      }
      const existingUser = await User.findOne({ where: { email } });
      if (existingUser) {
        return res.status(400).json({ message: 'User already exists' });
      }
      const defaultRole = await Role.findOne({ where: { name: 'user' } });
      if (!defaultRole) {
        return res.status(500).json({ message: 'Default role not found' });
      }
      const user = await User.create({
        username,
        email,
        password,
        RoleId: defaultRole.id
      });
      res.status(201).json({ message: 'User registered successfully' });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ message: 'Error registering user', error: error.message });
    }
  },

  async login(req, res) {
    try {
      const { email, password } = req.body;
      if (!email) {
        return res.status(400).json({ message: 'Email is required' });
      }
      const lockKey = `lock:login:${email.toLowerCase()}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Account locked due to multiple failed attempts. Please try again in 2 hours.' });
      }
      const user = await User.findOne({
        where: { email },
        include: [{ model: Role }]
      });
      const attemptKey = `attempt:login:${email.toLowerCase()}`;
      if (!user || !user.Role) {
        // Mitigate timing attacks
        await bcrypt.compare('dummy', '$2b$10$dummyhash');
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_LOGIN_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: LOGIN_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid credentials' });
      }
      if (googleSignInRoles.includes(user.Role.name)) {
        return res.status(403).json({ message: 'Please use Google Sign-In for your role' });
      }
      if (user.Role.name === 'admin' || user.Role.name === 'user') {
        if (!password) {
          return res.status(400).json({ message: 'Password is required for this role' });
        }
        const isValidPassword = await bcrypt.compare(password, user.password);
        if (!isValidPassword) {
          let attempts = await redisClient.incr(attemptKey);
          if (attempts === 1) {
            await redisClient.expire(attemptKey, 3600);
          }
          if (attempts >= MAX_LOGIN_ATTEMPTS) {
            await redisClient.set(lockKey, 'locked', { EX: LOGIN_LOCK_TIME });
            await redisClient.del(attemptKey);
          }
          return res.status(401).json({ message: 'Invalid credentials' });
        }
        // Reset attempts on success
        await redisClient.del(attemptKey);
        const verificationCode = generateVerificationCode();
        const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);
        const hashedCode = await bcrypt.hash(verificationCode, 10);
        await user.update({
          verificationToken: hashedCode,
          tokenExpires,
        });
        const emailSent = await sendVerificationEmail(email, verificationCode);
        if (!emailSent) {
          return res.status(500).json({ message: 'Failed to send verification email' });
        }
        return res.json({
          message: 'verify',
          email,
          userId: user.id,
        });
      } else {
        return res.status(403).json({ message: 'Unsupported role for this login method' });
      }
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ message: 'Error logging in', error: error.message });
    }
  },

  async verifyCode(req, res) {
    const { userId, code } = req.body;
    if (!userId || !code) {
      return res.status(400).json({ message: 'User ID and code are required' });
    }
    try {
      const lockKey = `lock:verify:${userId}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many failed attempts. Please try again in 2 hours.' });
      }
      const user = await User.findByPk(userId, { include: [{ model: Role }] });
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const attemptKey = `attempt:verify:${userId}`;
      if (!user.verificationToken || !(await bcrypt.compare(code, user.verificationToken))) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_VERIFY_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: VERIFY_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid verification code' });
      }
      if (!user.tokenExpires || new Date() > user.tokenExpires) {
        return res.status(401).json({ message: 'Verification code has expired' });
      }
      // Reset attempts on success
      await redisClient.del(attemptKey);
      await user.update({
        verificationToken: null,
        tokenExpires: null,
      });
      if (user.Role.name === 'admin' || user.Role.name === 'user') {
        const is2FAEnabled = await get2FASettingForRole(user.Role.id);
        if (is2FAEnabled) {
          if (!user.two_fa_setup) {
            const secret = generate2FASecret();
            await user.update({ two_fa_secret: secret.base32 });
            return res.json({ message: '2fa_setup', userId: user.id, secret: secret.base32 });
          }
          return res.json({ message: '2fa_required', userId: user.id });
        }
        if (!process.env.JWT_SECRET) {
          console.error('JWT_SECRET is not set');
          return res.status(500).json({ message: 'Server configuration error: JWT_SECRET is missing' });
        }
        const { encryptedToken, exp, fingerprintHash, deviceId } = generateEncryptedAccessToken(user, req);
        const refreshToken = generateRefreshToken();
        // Store both deviceId and fpHash for robust comparison later
        await redisClient.set(`refresh:${refreshToken}`, JSON.stringify({ userId: user.id, fpHash: fingerprintHash, deviceId }), { EX: 604800 }); // 7 days
        res.cookie('refreshToken', refreshToken, {
          httpOnly: true,
          secure: true,
          sameSite: 'strict',
          maxAge: 604800000 // 7 days in ms
        });
        return res.json({
          message: 'success',
          token: encryptedToken,
          expiresAt: exp,
          user: {
            id: user.id,
            username: user.username,
            email: user.email,
            role: user.Role.name,
            counterId: user.CounterId,
          },
        });
      } else {
        return res.status(403).json({ message: 'Unsupported role for this login method' });
      }
    } catch (error) {
      console.error('Verify code error:', error);
      res.status(500).json({ message: 'Error verifying code', error: error.message });
    }
  },

  async resendVerificationCode(req, res) {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ message: 'User ID is required' });
    }
    try {
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const verificationCode = generateVerificationCode();
      const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);
      const hashedCode = await bcrypt.hash(verificationCode, 10);
      await user.update({
        verificationToken: hashedCode,
        tokenExpires,
      });
      const emailSent = await sendVerificationEmail(user.email, verificationCode);
      if (!emailSent) {
        return res.status(500).json({ message: 'Failed to send verification email' });
      }
      return res.json({ message: 'Verification code resent successfully' });
    } catch (error) {
      console.error('Resend verification code error:', error);
      res.status(500).json({ message: 'Error resending verification code', error: error.message });
    }
  },

  async verify2FA(req, res) {
    const { userId, code } = req.body;
    try {
      const lockKey = `lock:2fa:${userId}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many failed attempts. Please try again in 2 hours.' });
      }
      const user = await User.findByPk(userId, { include: [{ model: Role }] });
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const attemptKey = `attempt:2fa:${userId}`;
      const verified = verify2FACode({ base32: user.two_fa_secret }, code);
      if (!verified) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_2FA_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: _2FA_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid 2FA code' });
      }
      // Reset attempts on success
      await redisClient.del(attemptKey);
      if (!user.two_fa_setup) {
        await user.update({ two_fa_setup: true });
      }
      if (!process.env.JWT_SECRET) {
        console.error('JWT_SECRET is not set');
        return res.status(500).json({ message: 'Server configuration error: JWT_SECRET is missing' });
      }
      const { encryptedToken, exp, fingerprintHash, deviceId } = generateEncryptedAccessToken(user, req);
      const refreshToken = generateRefreshToken();
      await redisClient.set(`refresh:${refreshToken}`, JSON.stringify({ userId: user.id, fpHash: fingerprintHash, deviceId }), { EX: 604800 }); // 7 days
      res.cookie('refreshToken', refreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: 604800000 // 7 days in ms
      });
      return res.json({
        message: 'success',
        token: encryptedToken,
        expiresAt: exp,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.Role.name,
          counterId: user.CounterId,
        },
      });
    } catch (error) {
      console.error('Verify 2FA error:', error);
      res.status(500).json({ message: 'Error verifying 2FA', error: error.message });
    }
  },

  async refresh(req, res) {
    const refreshToken = req.cookies.refreshToken;
    if (!refreshToken) {
      return res.status(400).json({ message: 'Refresh token is required' });
    }
    try {
      const stored = await redisClient.get(`refresh:${refreshToken}`);
      if (!stored) {
        return res.status(401).json({ message: 'Invalid refresh token' });
      }
      const parsed = JSON.parse(stored);
      const userId = parsed.userId;
      const storedDeviceId = parsed.deviceId; // may be undefined for very old tokens
      const storedFpHash = parsed.fpHash;
      const incomingRawDevice = req.headers['x-device-id'] || req.body.deviceId || 'unknown';
      const incomingDeviceId = normalizeDeviceId(incomingRawDevice);

      // If deviceId stored server-side, compare directly
      if (storedDeviceId) {
        if (incomingDeviceId !== storedDeviceId) {
          return res.status(401).json({ message: 'Device mismatch' });
        }
      } else {
        // Fallback: compare fingerprint hash (legacy)
        const recomputedFpHash = getFingerprintHash(incomingDeviceId, userId.toString());
        if (recomputedFpHash !== storedFpHash) {
          return res.status(401).json({ message: 'Device mismatch' });
        }
      }

      const user = await User.findByPk(userId, { include: [{ model: Role }] });
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const { encryptedToken, exp, fingerprintHash, deviceId } = generateEncryptedAccessToken(user, req);
      const newRefreshToken = generateRefreshToken();
      await redisClient.del(`refresh:${refreshToken}`);
      await redisClient.set(`refresh:${newRefreshToken}`, JSON.stringify({ userId: user.id, fpHash: fingerprintHash, deviceId }), { EX: 604800 });
      res.cookie('refreshToken', newRefreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: 604800000 // 7 days in ms
      });
      return res.json({
        message: 'success',
        token: encryptedToken,
        expiresAt: exp,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.Role.name,
          counterId: user.CounterId,
        },
      });
    } catch (error) {
      console.error('Refresh error:', error);
      res.status(500).json({ message: 'Error refreshing token', error: error.message });
    }
  },

  async googleSignIn(req, res) {
    const deviceId = req.query.deviceId || 'unknown';
    const authUrl = oAuth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/userinfo.profile',
	'https://www.googleapis.com/auth/gmail.readonly',
      ],
      state: JSON.stringify({ googleSignIn: true, deviceId })
    });
    res.json({ url: authUrl });
  },

  async googleCallback(req, res) {
    const { code, state } = req.query;
    if (!code) {
      return res.status(400).json({ message: 'Missing code in callback' });
    }
    try {
      const parsedState = state ? JSON.parse(state) : {};
      const deviceId = parsedState.deviceId || 'unknown';
      req.body.deviceId = deviceId; // Override for generateEncryptedAccessToken
      const { tokens } = await oAuth2Client.getToken(code);
      oAuth2Client.setCredentials(tokens);
      const oauth2 = google.oauth2({ version: 'v2', auth: oAuth2Client });
      const userInfo = await oauth2.userinfo.get();
      const googleEmail = userInfo.data.email;
      const user = await User.findOne({ where: { email: googleEmail }, include: [{ model: Role }] });
      if (!user) {
        const errorMessage = 'Email not found. Please contact administrators for registration';
        return res.redirect(`${process.env.FRONTEND_URL}/login?error=${encodeURIComponent(errorMessage)}`);
      }
      if (!googleSignInRoles.includes(user.Role.name)) {
        const errorMessage = 'Your role does not support Google Sign-In. Please use email and password to log in.';
        return res.redirect(`${process.env.FRONTEND_URL}/login?error=${encodeURIComponent(errorMessage)}`);
      }
      await user.update({
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token || null,
        expiry_date: tokens.expiry_date ? new Date(tokens.expiry_date) : null
      });
      if (!process.env.JWT_SECRET) {
        console.error('JWT_SECRET is not set');
        return res.status(500).json({ message: 'Server configuration error: JWT_SECRET is missing' });
      }
      const { encryptedToken, exp, fingerprintHash, deviceId } = generateEncryptedAccessToken(user, req);
      const refreshToken = generateRefreshToken();
      await redisClient.set(`refresh:${refreshToken}`, JSON.stringify({ userId: user.id, fpHash: fingerprintHash, deviceId }), { EX: 604800 });
      res.cookie('refreshToken', refreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        maxAge: 604800000 // 7 days in ms
      });
      const frontendUrl = process.env.FRONTEND_URL || 'https://studenttracking.in:6060';
      return res.redirect(
        302,
        `${frontendUrl}/login?token=${encodeURIComponent(encryptedToken)}&expiresAt=${exp}&user=${encodeURIComponent(JSON.stringify({
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.Role.name,
          counterId: user.CounterId,
        }))}`
      );
    } catch (error) {
      console.error('Google callback error:', error);
      res.status(500).json({ message: 'Error in Google callback', error: error.message });
    }
  },

  async logout(req, res) {
    const encryptedToken = req.headers.authorization?.split(' ')[1];
    const refreshToken = req.cookies.refreshToken;
    if (!encryptedToken) {
      return res.status(400).json({ message: 'No token provided' });
    }
    try {
      const bytes = CryptoJS.AES.decrypt(encryptedToken, process.env.TOKEN_ENCRYPTION_KEY);
      const token = bytes.toString(CryptoJS.enc.Utf8);
      if (!token) {
        return res.status(400).json({ message: 'Invalid token' });
      }
      const decoded = jwt.decode(token);
      if (!decoded || !decoded.exp) {
        return res.status(400).json({ message: 'Invalid token' });
      }
      const currentTime = Math.floor(Date.now() / 1000);
      const ttl = decoded.exp - currentTime;
      if (ttl > 0) {
        await redisClient.set(token, 'revoked', { EX: ttl });
      }
      if (refreshToken) {
        await redisClient.del(`refresh:${refreshToken}`);
      }
      res.clearCookie('refreshToken');
      res.json({ message: 'Logged out successfully' });
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({ message: 'Error logging out', error: error.message });
    }
  },

  async getProfile(req, res) {
    try {
      const user = await User.findByPk(req.user.userId, {
        include: [{ model: Role }],
        attributes: { exclude: ['password', 'access_token', 'refresh_token', 'two_fa_secret', 'verificationToken'] }
      });
      res.json(user);
    } catch (error) {
      console.error('Get profile error:', error);
      res.status(500).json({ message: 'Error fetching profile', error: error.message });
    }
  },

  async forgotPassword(req, res) {
    try {
      const { email } = req.body;
      if (!email) {
        return res.status(400).json({ message: 'Email is required' });
      }
      const lockKey = `lock:forgot:${email.toLowerCase()}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many requests. Please try again later.' });
      }
      const user = await User.findOne({ where: { email } });
      let emailSent = false;
      if (user && user.password) {
        const verificationCode = generateVerificationCode();
        const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);
        const hashedCode = await bcrypt.hash(verificationCode, 10);
        await user.update({
          verificationToken: hashedCode,
          tokenExpires,
        });
        emailSent = await sendVerificationEmail(email, verificationCode);
      }
      if (user && !emailSent) {
        return res.status(500).json({ message: 'Failed to send verification email' });
      }
      // Always return the same message
      return res.json({ message: 'If the email exists, a verification code has been sent', userId: user ? user.id : null });
    } catch (error) {
      console.error('Forgot password error:', error);
      res.status(500).json({ message: 'Error processing forgot password request', error: error.message });
    }
  },

  async verifyResetCode(req, res) {
    try {
      const { email, code } = req.body;
      if (!email || !code) {
        return res.status(400).json({ message: 'Email and code are required' });
      }
      const user = await User.findOne({ where: { email } });
      const attemptKey = `attempt:reset:${email.toLowerCase()}`;
      const lockKey = `lock:reset:${email.toLowerCase()}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many failed attempts. Please try again in 2 hours.' });
      }
      if (!user) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_VERIFY_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: VERIFY_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid verification code' });
      }
      if (!user.verificationToken || !(await bcrypt.compare(code, user.verificationToken))) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_VERIFY_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: VERIFY_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid verification code' });
      }
      if (!user.tokenExpires || new Date() > user.tokenExpires) {
        return res.status(401).json({ message: 'Verification code has expired' });
      }
      await redisClient.del(attemptKey);
      await user.update({
        verificationToken: null,
        tokenExpires: null,
      });
      if (user.two_fa_setup) {
        return res.json({ message: '2fa_required', userId: user.id });
      } else {
        const resetToken = crypto.randomBytes(32).toString('hex');
        const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);
        await user.update({
          verificationToken: resetToken,
          tokenExpires,
        });
        return res.json({ message: 'proceed_to_reset', resetToken });
      }
    } catch (error) {
      console.error('Verify reset code error:', error);
      res.status(500).json({ message: 'Error verifying code', error: error.message });
    }
  },

  async verifyReset2FA(req, res) {
    try {
      const { userId, code } = req.body;
      if (!userId || !code) {
        return res.status(400).json({ message: 'User ID and 2FA code are required' });
      }
      const lockKey = `lock:reset2fa:${userId}`;
      const isLocked = await redisClient.exists(lockKey);
      if (isLocked) {
        return res.status(403).json({ message: 'Too many failed attempts. Please try again in 2 hours.' });
      }
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      const attemptKey = `attempt:reset2fa:${userId}`;
      const verified = verify2FACode({ base32: user.two_fa_secret }, code);
      if (!verified) {
        let attempts = await redisClient.incr(attemptKey);
        if (attempts === 1) {
          await redisClient.expire(attemptKey, 3600);
        }
        if (attempts >= MAX_2FA_ATTEMPTS) {
          await redisClient.set(lockKey, 'locked', { EX: _2FA_LOCK_TIME });
          await redisClient.del(attemptKey);
        }
        return res.status(401).json({ message: 'Invalid 2FA code' });
      }
      await redisClient.del(attemptKey);
      const resetToken = crypto.randomBytes(32).toString('hex');
      const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);
      await user.update({
        verificationToken: resetToken,
        tokenExpires,
      });
      return res.json({ message: 'proceed_to_reset', resetToken });
    } catch (error) {
      console.error('Verify reset 2FA error:', error);
      res.status(500).json({ message: 'Error verifying 2FA', error: error.message });
    }
  },

  async resetPassword(req, res) {
    try {
      const { resetToken, newPassword } = req.body;
      if (!resetToken || !newPassword) {
        return res.status(400).json({ message: 'Reset token and new password are required' });
      }
      const user = await User.findOne({
        where: {
          verificationToken: resetToken,
          tokenExpires: { [require('sequelize').Op.gt]: new Date() },
        },
      });
      if (!user) {
        return res.status(401).json({ message: 'Invalid or expired reset token' });
      }
      if (newPassword.length < 8) {
        return res.status(400).json({ message: 'Password must be at least 8 characters long' });
      }
      const passwordRegex = /^(?=.*[a-zA-Z])(?=.*\d)(?=.*[!@#$%^&*])/;
      if (!passwordRegex.test(newPassword)) {
        return res.status(400).json({ message: 'Password must include letters, numbers, and symbols' });
      }
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await user.update({
        password: hashedPassword,
        verificationToken: null,
        tokenExpires: null,
      });
      return res.json({ message: 'Password reset successfully' });
    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({ message: 'Error resetting password', error: error.message });
    }
  },

  async initiateGoogleSignIn(req, res) {
    try {
      const { email } = req.body;
      if (!email) {
        return res.status(400).json({ message: 'Email is required' });
      }
      const user = await User.findOne({ where: { email }, include: [{ model: Role }] });
      let emailSent = false;
      if (user && googleSignInRoles.includes(user.Role.name)) {
        const verificationCode = generateVerificationCode();
        const tokenExpires = new Date(Date.now() + 10 * 60 * 1000);
        const hashedCode = await bcrypt.hash(verificationCode, 10);
        await user.update({
          verificationToken: hashedCode,
          tokenExpires,
        });
        emailSent = await sendVerificationEmail(email, verificationCode);
      }
      if (user && !emailSent) {
        return res.status(500).json({ message: 'Failed to send verification email' });
      }
      // Always return the same message to prevent enumeration
      return res.json({ message: 'If the email is registered for Google Sign-In, a verification code has been sent', userId: user ? user.id : null });
    } catch (error) {
      console.error('Initiate Google Sign-In error:', error);
      res.status(500).json({ message: 'Error initiating Google Sign-In', error: error.message });
    }
  },

  async verifyGoogleSignInCode(req, res) {
    try {
      const { userId, code } = req.body;
      if (!userId || !code) {
        return res.status(400).json({ message: 'User ID and code are required' });
      }
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
      if (!user.verificationToken || !(await bcrypt.compare(code, user.verificationToken))) {
        return res.status(401).json({ message: 'Invalid verification code' });
      }
      if (!user.tokenExpires || new Date() > user.tokenExpires) {
        return res.status(401).json({ message: 'Verification code has expired' });
      }
      await user.update({
        verificationToken: null,
        tokenExpires: null,
      });
      return res.json({ status: 'proceed' });
    } catch (error) {
      console.error('Verify Google Sign-In code error:', error);
      res.status(500).json({ message: 'Error verifying code', error: error.message });
    }
  }
};

module.exports = authController;
