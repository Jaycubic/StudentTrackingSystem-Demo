// models/Department.js
const { Model, DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const Organization = require('./Organization');
const Location     = require('./Location');

class Department extends Model {
  static associate() {
    this.belongsTo(Organization, {
      foreignKey: 'organizationName',
      targetKey: 'name',
      as: 'organizationObj',
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    });
    this.belongsTo(Location, {
      foreignKey: 'locationName',
      targetKey: 'locationName',
      as: 'locationObj',
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    });
  }
}

Department.init({
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  departmentName: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  organizationName: {
    type: DataTypes.STRING,
    allowNull: false,
    references: { model: Organization, key: 'name' },
  },
  locationName: {
    type: DataTypes.STRING,
    allowNull: false,
    references: { model: Location, key: 'locationName' },
  },
  hodName: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  hodEmail: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: { isEmail: { msg: "Must be a valid email" } },
  },
}, {
  sequelize,
  modelName: 'Department',
  tableName: 'departments',
  timestamps: true,
  freezeTableName: true,
});

module.exports = Department;
