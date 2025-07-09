const sequelize = require('../config/database'); 
const Organization = require('./Organization');
const Location = require('./Location');
const Department = require('./Department');
const User = require('./User');
const Role = require('./Role');
const Setting = require('./Setting');

const models = {
  Organization,
  Location,
  Department,
  User,
  Role,
  Setting
};

Object.values(models).forEach(model => {
  if (model.associate) {
    model.associate(models);
  }
});

// Set up associations
Role.hasMany(User);
User.belongsTo(Role);

module.exports = models;
