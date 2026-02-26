import { mockOrganizations } from '../mocks/mockData';

class OrganizationService {
  async getOrganizations() {
    return mockOrganizations;
  }

  async getOrganizationById(id) {
    return mockOrganizations.find(o => o.id === parseInt(id)) || null;
  }

  async createOrganization(organizationData) {
    return { message: 'Organization created (Demo Mode)', organization: organizationData };
  }

  async updateOrganization(id, organizationData) {
    return { message: 'Organization updated (Demo Mode)' };
  }

  async deleteOrganization(id) {
    return { message: 'Organization deleted (Demo Mode)' };
  }
}

export const organizationService = new OrganizationService();
