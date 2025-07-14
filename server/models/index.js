const sequelize = require('../config/database'); 
const Organization = require('./Organization');
const Location = require('./Location');
const Department = require('./Department');
const User = require('./User');
const Role = require('./Role');
const Setting = require('./Setting');
const ActivityTracker = require('./ActivityTracker');
const UserNotificationStatus = require('./UserNotificationStatus');

const models = {
  Organization,
  Location,
  Department,
  User,
  Role,
  Setting,
  ActivityTracker,
  UserNotificationStatus
};

Object.values(models).forEach(model => {
  if (model.associate) {
    model.associate(models);
  }
});

// Set up associations
Role.hasMany(User);
User.belongsTo(Role);

User.hasMany(UserNotificationStatus, { foreignKey: 'userId' });
ActivityTracker.hasMany(UserNotificationStatus, { foreignKey: 'activityId' });
UserNotificationStatus.belongsTo(User, { foreignKey: 'userId' });
UserNotificationStatus.belongsTo(ActivityTracker, { foreignKey: 'activityId' });

module.exports = models;
