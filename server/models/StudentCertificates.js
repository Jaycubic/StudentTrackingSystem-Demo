const { Model, DataTypes } = require('sequelize');
const sequelize = require('../config/database');

class StudentCertificates extends Model {}

StudentCertificates.init({
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  Rank: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Rank'
  },
  StudentNum: {
    type: DataTypes.STRING(255),
    allowNull: false,
    unique: true,
    field: 'Student Num'
  },
  Name: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Name'
  },
  Semester4CGPA: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Semester 4 CGPA'
  },
  Major: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Major'
  },
  Minor: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Minor'
  },
  DisciplinaryAction: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Disciplinary Action'
  },
  Dues: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Dues'
  },
  Documents: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Documents'
  },
  AcademicIntegrity: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Academic Integrity'
  },
  AcademicMonitoringReviewCommittee: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Academic Monitoring & Review Committee'
  },
  ProgramOfficeComments: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Program Office Comments'
  },
}, {
  sequelize,
  modelName: 'StudentCertificates',
  tableName: 'StudentCertificates',
  timestamps: false,
});

module.exports = StudentCertificates;
