import { mockCertificates } from '../mocks/mockData';

const certificatesService = {
  uploadExcel: async (file) => {
    return { message: 'Excel uploaded successfully (Demo Mode)' };
  },

  generateCertificate: async (studentIds) => {
    return { message: 'Certificates generated successfully (Demo Mode)' };
  },

  getCertificates: async (page, filters) => {
    const limit = 10;
    const startIndex = (page - 1) * limit;
    return {
      certificates: mockCertificates.slice(startIndex, startIndex + limit),
      total: mockCertificates.length,
      pages: Math.ceil(mockCertificates.length / limit)
    };
  },

  getTotalCount: async (filters) => {
    return mockCertificates.length;
  },
};

export default certificatesService;
