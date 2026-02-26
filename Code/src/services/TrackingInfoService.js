import { mockStudents } from '../mocks/mockData';

const TrackingInfoService = {
  getTrackingDetails: async (page = 1, filters = {}) => {
    const limit = 10;
    const startIndex = (page - 1) * limit;
    return {
      trackingInfo: mockStudents.slice(startIndex, startIndex + limit).map(s => ({
        ...s,
        InTime: '08:00 AM',
        OutTime: '06:00 PM'
      })),
      total: mockStudents.length,
      pages: Math.ceil(mockStudents.length / limit)
    };
  },

  getTotalCount: async (filters = {}) => {
    return mockStudents.length;
  },

  updateStudent: async (id, updateData) => {
    return { success: true, message: 'Tracking info updated (Demo Mode)' };
  },

  deleteStudent: async (id) => {
    return { success: true, message: 'Record deleted (Demo Mode)' };
  },
};

export default TrackingInfoService;
