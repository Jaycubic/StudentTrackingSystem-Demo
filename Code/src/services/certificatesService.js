import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/api/certificates';

const certificatesService = {
  uploadExcel: async (file) => {
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        throw new Error('No authentication token found');
      }
      const formData = new FormData();
      formData.append('file', file);
      const response = await axios.post(`${API_URL}/upload`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'multipart/form-data'
        }
      });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to upload Excel file');
    }
  },

  generateCertificate: async (studentIds, semester, academicYear) => {
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        throw new Error('No authentication token found');
      }
      // Ensure IDs are integers
      const parsedStudentIds = studentIds.map(id => parseInt(id, 10)).filter(id => !isNaN(id));
      if (parsedStudentIds.length === 0) {
        throw new Error('No valid student IDs provided');
      }
      const response = await axios.post(`${API_URL}/generate`, {
        studentIds: parsedStudentIds,
        semester,
        academicYear
      }, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to generate certificates');
    }
  },

  getCertificates: async (page, filters) => {
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        throw new Error('No authentication token found');
      }
      const response = await axios.get(`${API_URL}?page=${page}&search=${filters.search || ''}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to fetch certificates');
    }
  },

  getTotalCount: async (filters) => {
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        throw new Error('No authentication token found');
      }
      const response = await axios.get(`${API_URL}/count?search=${filters.search || ''}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      return response.data.count;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to fetch total count');
    }
  },
};

export default certificatesService;
