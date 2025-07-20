const { Model, DataTypes } = require('sequelize');
const sequelize = require('../config/database');

class PunchLog extends Model {}

PunchLog.init({
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  EmployeeCode: {
    type: DataTypes.STRING(50),
    allowNull: false,
  },
  PunchTime: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  DeviceId: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  CreatedAt: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
  },
}, {
  sequelize,
  modelName: 'PunchLog',
  tableName: 'PunchLog',
  timestamps: false,
});

module.exports = PunchLog;
