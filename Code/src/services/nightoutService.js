import { mockNightoutLogs } from '../mocks/mockData';

class NightoutService {
  async getLogs(page = 1, limit = 20, q = '', batch = '', rc = '', emailStatus = '') {
    let logs = [...mockNightoutLogs];
    // Simple filter
    if (q) {
      logs = logs.filter(l => l.StudentName.toLowerCase().includes(q.toLowerCase()));
    }
    const startIndex = (page - 1) * limit;
    return {
      logs: logs.slice(startIndex, startIndex + limit),
      total: logs.length,
      pages: Math.ceil(logs.length / limit)
    };
  }

  async sendEmails(ids = []) {
    return { message: 'Emails enqueued successfully (Demo Mode)' };
  }

  async processNow() {
    return { message: 'Nightout process triggered (Demo Mode)' };
  }

  async downloadEmailLogs() {
    // In demo mode, we might not have a file to download easily without complex blob creation
    // For now, just alert
    throw new Error('Email log download is not available in the Demo Version.');
  }
}

export const nightoutService = new NightoutService();
export default nightoutService;
