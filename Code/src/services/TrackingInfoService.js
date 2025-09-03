import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/students';

const TrackingInfoService = {
  getTrackingDetails: async (page = 1, filters = {}) => {
    const { search = '', inout = '', fromDate = '', toDate = '' } = filters;
    const url = (fromDate || toDate) ? `${API_URL}/tracking-by-date` : `${API_URL}/tracking-info`;
    try {
      const response = await axios.get(url, {
        params: { page, search, inout, fromDate, toDate }
      });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to fetch tracking details');
    }
  },

  getTotalCount: async (filters = {}) => {
    const { search = '', inout = '', fromDate = '', toDate = '' } = filters;
    try {
      const response = await axios.get(`${API_URL}/total-count`, {
        params: { search, inout, fromDate, toDate }
      });
      return response.data.total;
    } catch (error) {
      throw new Error('Failed to fetch total tracking count');
    }
  },

  updateStudent: async (id, updateData) => {
    try {
      const response = await axios.patch(`${API_URL}/${id}`, updateData);
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to update student');
    }
  },

  deleteStudent: async (id) => {
    try {
      await axios.delete(`${API_URL}/${id}`);
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to delete student');
    }
  },
};

export default TrackingInfoService;
