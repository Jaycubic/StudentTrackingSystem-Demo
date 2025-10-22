const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const AutoNightoutSwitch = sequelize.define(
  'AutoNightoutSwitch',
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    description: {
      type: DataTypes.STRING(255),
      allowNull: false,
      defaultValue: 'Automatic Nightout',
    },
    status: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  },
  {
    tableName: 'AutoNightoutSwitch',
    timestamps: false,
  }
);

module.exports = AutoNightoutSwitch;