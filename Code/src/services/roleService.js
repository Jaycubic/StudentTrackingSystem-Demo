import { mockRoles, mockUsers } from '../mocks/mockData';

class RoleService {
  async getRoles() {
    return mockRoles.map(role => ({
      ...role,
      userCount: mockUsers.filter(u => u.role === role.name).length
    }));
  }

  async getRoleById(id) {
    return mockRoles.find(r => r.id === parseInt(id)) || null;
  }

  async createRole(roleData) {
    return { ...roleData, id: Date.now() };
  }

  async updateRole(id, roleData) {
    return { ...roleData, id };
  }

  async deleteRole(id) {
    return { success: true };
  }
}

export const roleService = new RoleService();
