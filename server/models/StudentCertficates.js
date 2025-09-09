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
    field: 'Rank',
  },
  StudentNum: {
    type: DataTypes.STRING(255),
    allowNull: false,
    unique: true,
    field: 'Student Num',
  },
  Name: {
    type: DataTypes.STRING(255),
    allowNull: false,
    field: 'Name',
  },
  Degree: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Degree',
  },
  AcademicYear: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'AcademicYear',
  },
  Semester: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Semester',
  },
  Dean: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Dean',
  },
  Gender: {
    type: DataTypes.STRING(50),
    allowNull: true,
    field: 'Gender',
  },
  Date: {
    type: DataTypes.DATEONLY, // SQL DATE type
    allowNull: true,
    field: 'Date',
  },
  Design: {
    type: DataTypes.STRING(255),
    allowNull: true,
    field: 'Design',
  },
}, {
  sequelize,
  modelName: 'StudentCertificates',
  tableName: 'StudentCertificates',
  timestamps: false,
});

module.exports = StudentCertificates;
