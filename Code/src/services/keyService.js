import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/keys';

const keyService = {
  issueKey: async (studentId) => {
    return { message: 'Key issued (Demo Mode)', studentId };
  },

  returnKey: async (studentId) => {
    return { message: 'Key returned (Demo Mode)', studentId };
  },

  getKeyStatus: async (studentId) => {
    return { status: 'issued', studentId };
  },
};

export default keyService;
