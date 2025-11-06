// Updated studentInfoService.js
import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/students';

const studentInfoService = {
  getStudents: async (page = 1, filters = {}, sortField = '', sortDir = '') => {
    try {
      const params = { page, ...filters };
      if (sortField) params.sortField = sortField;
      if (sortDir) params.sortDir = sortDir;
      const response = await axios.get(`${API_URL}/student-info`, {
        params
      });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to fetch students');
    }
  },

  getTotalCount: async (filters = {}) => {
    try {
      const response = await axios.get(`${API_URL}/total-count`, {
        params: filters
      });
      return response.data.total;
    } catch (error) {
      throw new Error('Failed to fetch total student count');
    }
  },

  getUnique: async (column, filterText = '') => {
    try {
      const params = { unique: true, column, filter: filterText };
      const response = await axios.get(`${API_URL}/student-info`, { params });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to fetch unique values');
    }
  },

  getBatches: async () => {
    try {
      const response = await axios.get(`${API_URL}/batches`);
      return response.data;
    } catch (error) {
      throw new Error('Failed to fetch batches');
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

  createStudent: async (studentData) => {
    try {
      const response = await axios.post(`${API_URL}`, studentData);
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to create student');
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

  getStudentPhoto: async (photoId) => {
    try {
      const response = await axios.get(`${API_URL}/photos/${photoId}`, {
        responseType: 'blob' // Expecting an image file
      });
      return URL.createObjectURL(response.data); // Convert blob to URL for frontend use
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to fetch student photo');
    }
  },

  uploadStudentPhoto: async (photoId, file) => {
    try {
      const formData = new FormData();
      formData.append('photo', file);
      const response = await axios.post(`${API_URL}/photos/${photoId}`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to upload photo');
    }
  },
};

export default studentInfoService;