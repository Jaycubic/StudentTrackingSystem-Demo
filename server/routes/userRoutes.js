const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { validateToken, requireAdmin } = require('../middleware/auth');

// User management routes
router.get('/', validateToken, requireAdmin, userController.getAllUsers);
router.post('/', userController.createUser);

// Non‑ID routes must come before any `/:id` catch‑all
router.get('/rc-usernames', validateToken, userController.getRCUsernames);

// More specific PUT comes before the generic `/:id`
router.put('/:id/role', validateToken, requireAdmin, userController.updateUserRole);

// Now the generic `/:id` routes
router.get('/:id', validateToken, requireAdmin, userController.getUserById);
router.put('/:id', validateToken, requireAdmin, userController.updateUser);
router.delete('/:id', validateToken, requireAdmin, userController.deleteUser);

module.exports = router;
