const { DataTypes } = require("sequelize");

const sequelize = require("../config/database");

const FlaggedStudent = sequelize.define(
  "FlaggedStudent",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    studentName: {
      type: DataTypes.STRING,
      field: "student_name",
      allowNull: false,
    },
    studentCvueNo: {
      type: DataTypes.INTEGER,
      field: "student_cvue_no",
      allowNull: false,
    },
    batch: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    rcName: {
      type: DataTypes.STRING,
      field: "rc_name",
      allowNull: false,
    },
    noOfDays: {
      type: DataTypes.FLOAT,
      field: "no_of_days",
      allowNull: false,
    },
    comment: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    status: {
      type: DataTypes.TINYINT,
      defaultValue: 1,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    updatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  },
  {
    tableName: "flagged_students",
    timestamps: true,
  }
);

module.exports = FlaggedStudent;
