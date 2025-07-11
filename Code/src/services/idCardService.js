import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/api/pdf';

const idCardService = {
  generatePDF: async (studentIds) => {
    try {
      const response = await axios.post(`${API_URL}/generate`, { studentIds });
      return response.data;
    } catch (error) {
      throw new Error(error.response?.data?.message || 'Failed to generate PDF');
    }
  },
};

export default idCardService;
