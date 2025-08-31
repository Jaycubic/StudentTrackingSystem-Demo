// models/NightoutReport.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// NightoutReport model maps to the `nightout_report` table.
// DB column names contain spaces/colons — we expose nice camelCase attributes
// and map them to the real column names via `field`.
const NightoutReport = sequelize.define('NightoutReport', {
  caseNumber: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Case Number'
  },
  studentBatch: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Student Batch'
  },
  contactName: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Contact Name'
  },
  contactEmail: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Contact: Email'
  },
  cvueStudentNumber: {
    // BIGINT in DB; use BIGINT in Sequelize. If numbers are very large you may
    // prefer STRING to avoid JS integer precision issues.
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
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'RC Email'
  },
  dateTimeOpened: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'Date/Time Opened'
  }
}, {
  tableName: 'nightout_report',
  timestamps: false,
  freezeTableName: true
});

module.exports = NightoutReport;
