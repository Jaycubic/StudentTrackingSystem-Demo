import { mockUsers, mockDepartments } from '../mocks/mockData';

class UserService {
  async getUsers() {
    return mockUsers;
  }

  async getUserById(id) {
    return mockUsers.find(u => u.id === parseInt(id)) || null;
  }

  async createUser(userData) {
    return { message: 'User created successfully (Demo Mode)', user: userData };
  }

  async updateUser(id, userData) {
    return { message: 'User updated successfully (Demo Mode)' };
  }

  async deleteUser(id) {
    return { message: 'User deleted successfully (Demo Mode)' };
  }

  async getEmployeeByCode(code) {
    return { name: 'Demo Employee', code: code, department: 'Demo Dept' };
  }

  async getRCUsernames() {
    return mockUsers.filter(u => u.role === 'Staff').map(u => u.username);
  }
}

export const userService = new UserService();
