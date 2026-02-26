import { mockStudents } from '../mocks/mockData';

class StudentStatusService {
  async getStudentStatusData(page = 1, filters = {}) {
    const limit = 10;
    const startIndex = (page - 1) * limit;
    return {
      students: mockStudents.slice(startIndex, startIndex + limit),
      total: mockStudents.length,
      pages: Math.ceil(mockStudents.length / limit)
    };
  }

  async updateStudent(id, data) {
    return { message: 'Status updated (Demo Mode)' };
  }

  async getStudentStatusCounts() {
    return {
      total: mockStudents.length,
      active: mockStudents.filter(s => s.Status === 'Active').length,
      inactive: mockStudents.filter(s => s.Status !== 'Active').length
    };
  }
}

export const studentStatusService = new StudentStatusService();
