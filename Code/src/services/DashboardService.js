import { mockDashboardData } from '../mocks/mockData';

const DashboardService = {
  getTotalStudents: async () => {
    return mockDashboardData.totalStudents;
  },
  getGenderBatchCount: async () => {
    return mockDashboardData.genderBatchCount;
  },
  getRCFilledCount: async () => {
    return mockDashboardData.rcFilledCount;
  },
  getRCCount: async () => {
    return mockDashboardData.rcCount;
  },
  getCityWithHighest: async () => {
    return mockDashboardData.cityHighest;
  },
  getCityCount: async () => {
    return mockDashboardData.cityCount;
  },
  getInOutCount: async () => {
    return mockDashboardData.inOutCount;
  },
  getInOutBatchCount: async () => {
    return mockDashboardData.inOutBatchCount;
  },
};

export default DashboardService;
