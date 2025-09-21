import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/students';

const ParentInfoService = {
  getParentDetails: async (page = 1, filters = {}) => {
    const { search = '', rcName = '' } = filters;
    try {
      const response = await axios.get(`${API_URL}/parents-info`, {
        params: { page, search, rcName }
      });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to fetch parent details');
    }
  },

  getTotalCount: async (filters = {}) => {
    const { search = '', rcName = '' } = filters;
    try {
      const response = await axios.get(`${API_URL}/total-count`, {
        params: { search, rcName }
      });
      return response.data.total;
    } catch (error) {
      throw new Error('Failed to fetch total student count');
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

  getRCNames: async () => {
    try {
      const response = await axios.get(`${API_URL}/rc-names`);
      return response.data;
    } catch (error) {
      throw new Error('Failed to fetch RC names');
    }
  },
};

export default ParentInfoService;
