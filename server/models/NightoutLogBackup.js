// models/NightoutLogBackup.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const NightoutLogBackup = sequelize.define('NightoutLogBackup', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true,
    allowNull: false,
    field: 'id'
  },
  cvueStudentNumber: {
    type: DataTypes.BIGINT,
    allowNull: true,
    field: 'CVUE Student Number'
  },
  batch: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Batch'
  },
  studentName: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Student Name'
  },
  gender: {
    type: DataTypes.STRING(50),
    allowNull: true,
    field: 'Gender'
  },
  emailId: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Email ID'
  },
  rcName: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'RC Name'
  },
  inOut: {
    type: DataTypes.STRING(50),
    allowNull: true,
    field: 'IN-OUT'
  },
  deviceName: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Device Name'
  },
  deviceId: {
    type: DataTypes.STRING(100),
    allowNull: true,
    field: 'DeviceId'
  },
  lastPunchDate: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'Last Punch Date'
  },
  fatherEmailId: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Father Email ID'
  },
  motherEmailId: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Mother Email ID'
  },
  createdAt: {
    type: DataTypes.DATE,
    allowNull: false,
    field: 'createdAt'
  },
  updatedAt: {
    type: DataTypes.DATE,
    allowNull: false,
    field: 'updatedAt'
  }
}, {
  tableName: 'NightoutLogsBackup',
  timestamps: true,
  freezeTableName: true
});

module.exports = NightoutLogBackup;
