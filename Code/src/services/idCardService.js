import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/api/pdf';

const idCardService = {
  generatePDF: async (studentIds) => {
    return { message: 'PDF Generation triggered (Demo Mode). Link would appear here.', url: '#' };
  },
};

export default idCardService;
