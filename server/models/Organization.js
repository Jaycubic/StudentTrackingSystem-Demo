const { Model, DataTypes } = require('sequelize');
const sequelize = require('../config/database');

class Organization extends Model {
  // Get all organizations
  static async getAll() {
    return await this.findAll();
  }

  // Get a single organization by ID
  static async getById(id) {
    return await this.findByPk(id);
  }

  // Create a new organization
  static async createOrganization(data) {
    return await this.create(data);
  }

  // Update an organization by ID
  static async updateOrganization(id, updatedData) {
    const organization = await this.findByPk(id);
    if (!organization) return null;
    await organization.update(updatedData);
    return organization;
  }

  // Delete an organization by ID
  static async deleteOrganization(id) {
    const organization = await this.findByPk(id);
    if (!organization) return null;
    await organization.destroy();
    return organization;
  }
}

Organization.init(
  {
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    address: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    phoneNumber: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: {
        isEmail: true,
      },
    },
    websiteLink: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    contactPersonName: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    contactPersonMobile: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    personEmail: {
      type: DataTypes.STRING,
      allowNull: true,
      validate: {
        isEmail: true,
      },
    },
    gstNumber: {
      type: DataTypes.STRING,
      allowNull: true,
    },
  },
  {
    sequelize,
    modelName: 'Organization',
    tableName: 'organizations',
  }
);

module.exports = Organization;
