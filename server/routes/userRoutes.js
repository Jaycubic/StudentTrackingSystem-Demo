const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { validateToken, requireAdmin } = require('../middleware/auth');

// User management routes
router.get('/', validateToken, requireAdmin, userController.getAllUsers);
router.post('/', userController.createUser);
router.get('/:id', validateToken, requireAdmin, userController.getUserById);
router.put('/:id/role', validateToken, requireAdmin, userController.updateUserRole);
router.put('/:id', validateToken, requireAdmin, userController.updateUser);
router.delete('/:id', validateToken, requireAdmin, userController.deleteUser);

module.exports = router;