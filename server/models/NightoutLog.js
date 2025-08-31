// models/NightoutLog.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const NightoutLog = sequelize.define('NightoutLog', {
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
  departureDate: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Departure Date'
  },
  returnDate: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Return Date'
  },
  purposeOfTheVisit: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Purpose Of The Visit'
  },
  rcEmail: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'RC Email'
  },
  dateTimeOpened: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Date/Time Opened'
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
  tableName: 'NightoutLogs',
  timestamps: true,
  freezeTableName: true
});

module.exports = NightoutLog;
