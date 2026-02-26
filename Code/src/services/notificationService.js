import { mockStudents } from '../mocks/mockData';

const notificationService = {
  getNotifications: async (params = {}) => {
    // Return sample flagged students
    return {
      list: mockStudents.slice(0, 5).map(s => ({ ...s, flagReason: 'Demo Flag' })),
      total: 5
    };
  },

  getAllNotifications: async (params = {}) => {
    return {
      list: mockStudents.slice(0, 5).map(s => ({ ...s, flagReason: 'Demo Flag' })),
      total: 5
    };
  },

  updateFlagged: async (id, data) => {
    return { message: 'Notification updated (Demo Mode)' };
  },
};

export default notificationService;
