// models/User.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const bcrypt = require('bcrypt');

const User = sequelize.define('User', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  UserID: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true
  },
  username: {
    type: DataTypes.STRING,
    allowNull: false
  },
  email: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    validate: {
      isEmail: true
    }
  },
  Department: {
    type: DataTypes.STRING,
    allowNull: true
  },
  CounterId: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'Counters',
      key: 'id'
    }
  },
  password: {
    type: DataTypes.STRING,
    allowNull: true
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true
  },
  roleId: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'Roles',
      key: 'id'
    }
  },
  access_token: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  refresh_token: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  expiry_date: {
    type: DataTypes.DATE,
    allowNull: true
  },
  two_fa_secret: {
    type: DataTypes.STRING(255),
    allowNull: true
  },
  two_fa_setup: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  },
  verificationToken: {
    type: DataTypes.STRING,
    allowNull: true
  },
  tokenExpires: {
    type: DataTypes.DATE,
    allowNull: true
  }
});

// Hash password before saving (creation)
User.beforeCreate(async (user) => {
  if (user.password) {
    user.password = await bcrypt.hash(user.password, 10);
  }
});

// Hash password before saving (updates)
User.beforeUpdate(async (user) => {
  if (user.changed('password') && user.password) {
    user.password = await bcrypt.hash(user.password, 10);
  }
});

// Hooks for activity tracking with error logging
User.afterCreate(async (user, options) => {
  try {
    const { logAction } = require('../controllers/auditLogController');
    const ActivityTracker = require('../models').ActivityTracker; 
    const performedBy = options.performedBy || user.id;
    
    // Log to ActivityTracker (existing)
    await ActivityTracker.create({
      performedBy,
      activityType: 'user_added',
      details: { userId: user.id, username: user.username }
    });

    // Log to AuditLog (new)
    const adminUser = options.user || { username: 'System', role: 'System', email: 'system@system.com' };
    await logAction(adminUser, 'ADD', 'Users', user.id, { username: user.username, email: user.email });

  } catch (error) {
    console.error('Error in afterCreate hook for User:', error);
  }
});

User.afterDestroy(async (user, options) => {
  try {
    const { logAction } = require('../controllers/auditLogController');
    const ActivityTracker = require('../models').ActivityTracker; 
    const performedBy = options.performedBy || user.id;
    if (performedBy !== user.id) { 
      await ActivityTracker.create({
        performedBy,
        activityType: 'user_deleted',
        details: { userId: user.id, username: user.username }
      });
    }

    // Log to AuditLog (new)
    const adminUser = options.user || { username: 'System', role: 'System', email: 'system@system.com' };
    await logAction(adminUser, 'DELETE', 'Users', user.id, { username: user.username, email: user.email });

  } catch (error) {
    console.error('Error in afterDestroy hook for User:', error);
  }
});

module.exports = User;
