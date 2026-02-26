import { mockStudents } from '../mocks/mockData';

class ReportService {
  async getReportData(page = 1, filters = {}) {
    return {
      data: mockStudents,
      total: mockStudents.length,
      pages: 1
    };
  }

  async updateReportData(id, data) {
    return { message: 'Report updated (Demo Mode)' };
  }

  async getBatches() {
    return [...new Set(mockStudents.map(s => s.Batch))].filter(v => v);
  }
}

export const reportService = new ReportService();
