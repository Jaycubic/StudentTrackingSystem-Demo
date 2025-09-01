// models/EmailLog.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const EmailLog = sequelize.define('EmailLog', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true
  },
  nightoutLogId: {
    type: DataTypes.INTEGER,
    allowNull: true,
    field: 'nightout_log_id'
  },
  cvue: {
    type: DataTypes.STRING,
    allowNull: true
  },
  studentName: {
    type: DataTypes.STRING,
    allowNull: true
  },
  toEmail: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'to_email'
  },
  ccEmail: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'cc_email'
  },
  subject: {
    type: DataTypes.STRING,
    allowNull: true
  },
  body: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  success: {
    type: DataTypes.TINYINT,
    defaultValue: 0,
    allowNull: false
  },
  errorMessage: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'error_message'
  },
  sentAt: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'sent_at'
  }
}, {
  tableName: 'email_logs',
  timestamps: false
});

module.exports = EmailLog;
