const User = require('./User');
const Role = require('./Role');
const Setting = require('./Setting');

// Set up associations
Role.hasMany(User);
User.belongsTo(Role);

module.exports = {
  User,
  Role,
  Setting
}; 