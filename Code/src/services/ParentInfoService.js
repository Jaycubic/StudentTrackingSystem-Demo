import { mockStudents } from '../mocks/mockData';

const ParentInfoService = {
  getParentDetails: async (page = 1, filters = {}) => {
    const limit = 10;
    const startIndex = (page - 1) * limit;
    // Map students to parent info structure if needed, but the original seems to just return students with parent fields
    return {
      students: mockStudents.slice(startIndex, startIndex + limit),
      total: mockStudents.length,
      pages: Math.ceil(mockStudents.length / limit)
    };
  },

  getTotalCount: async (filters = {}) => {
    return mockStudents.length;
  },

  updateStudent: async (id, updateData) => {
    return { message: 'Parent Info updated (Demo Mode)' };
  },

  deleteStudent: async (id) => {
    return { message: 'Student deleted (Demo Mode)' };
  },

  getRCNames: async () => {
    return [...new Set(mockStudents.map(s => s.RCName))].filter(v => v);
  },
};

export default ParentInfoService;
