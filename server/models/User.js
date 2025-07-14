const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const bcrypt = require('bcrypt');
const ActivityTracker = require('./ActivityTracker');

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
    allowNull: false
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

// Hash password before saving
User.beforeCreate(async (user) => {
  if (user.password) {
    user.password = await bcrypt.hash(user.password, 10);
  }
});

// Hooks for activity tracking
User.afterCreate(async (user, options) => {
  const performedBy = options.performedBy || user.id; // Fallback to self if not provided
  await ActivityTracker.create({
    performedBy,
    activityType: 'user_added',
    details: { userId: user.id, username: user.username }
  });
});

User.afterDestroy(async (user, options) => {
  const performedBy = options.performedBy || user.id;
  await ActivityTracker.create({
    performedBy,
    activityType: 'user_deleted',
    details: { userId: user.id, username: user.username }
  });
});

User.afterUpdate(async (user, options) => {
  const performedBy = options.performedBy || user.id;
  if (user._previousDataValues.CounterId !== user.CounterId) {
    await ActivityTracker.create({
      performedBy,
      activityType: 'user_counterid_updated',
      details: { userId: user.id, oldCounterId: user._previousDataValues.CounterId, newCounterId: user.CounterId }
    });
  }
});

module.exports = User;
