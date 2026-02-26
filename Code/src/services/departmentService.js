import { mockDepartments } from '../mocks/mockData';

class DepartmentService {
  async getDepartments() {
    return mockDepartments;
  }

  async getDepartmentById(id) {
    return mockDepartments.find(d => d.id === parseInt(id)) || null;
  }

  async createDepartment(departmentData) {
    return { message: 'Department created successfully (Demo Mode)', department: departmentData };
  }

  async updateDepartment(id, departmentData) {
    return { message: 'Department updated successfully (Demo Mode)' };
  }

  async deleteDepartment(id) {
    return { message: 'Department deleted successfully (Demo Mode)' };
  }
}

export const departmentService = new DepartmentService();

