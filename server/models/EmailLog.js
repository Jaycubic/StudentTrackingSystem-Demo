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
  /**
   * Store sentAt as a string (IST-formatted) to avoid timezone conversion on write.
   * Your code already writes strings like 'YYYY-MM-DD HH:mm:ss' in Asia/Kolkata.
   */
  sentAt: {
    type: DataTypes.STRING,
    allowNull: true,
    field: 'sent_at'
  },

  /**
   * NEW: sentForDate records the YYYY-MM-DD date this log is "for".
   * Use DataTypes.DATEONLY so Sequelize maps to the DATE column without time.
   */
  sentForDate: {
    type: DataTypes.DATEONLY,
    allowNull: true,
    field: 'sent_for_date'
  }
}, {
  tableName: 'email_logs',
  timestamps: false,
  indexes: [
    // helpful index for queries scoped by nightout_log_id + sent_for_date
    {
      name: 'idx_nightout_sent_for_date',
      fields: ['nightout_log_id', 'sent_for_date']
    }
  ]
});

module.exports = EmailLog;
