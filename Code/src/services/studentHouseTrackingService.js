import { mockStudents } from '../mocks/mockData';

const studentHouseTrackingService = {
  getHousingDetails: async (page = 1, filters = {}) => {
    const limit = 10;
    const startIndex = (page - 1) * limit;
    return {
      students: mockStudents.slice(startIndex, startIndex + limit),
      total: mockStudents.length,
      pages: Math.ceil(mockStudents.length / limit)
    };
  },

  getTotalCount: async (filters = {}) => {
    return mockStudents.length;
  },

  getRCNames: async () => {
    return [...new Set(mockStudents.map(s => s.RCName))].filter(v => v);
  },

  updateStudent: async (id, updateData) => {
    return { message: 'Housing info updated (Demo Mode)' };
  },

  deleteStudent: async (id) => {
    return { message: 'Student removed from housing (Demo Mode)' };
  },
};

export default studentHouseTrackingService;
