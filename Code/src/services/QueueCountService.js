import { mockLocations, mockQueues } from '../mocks/mockData';

class QueueCountService {
  async getQueueCounts() {
    return { total: mockQueues.length, waiting: mockQueues.filter(q => q.status === 'waiting').length };
  }

  async getQueueList(locationName, DeviceId, department, page = 1, limit = 100, date) {
    return {
      list: mockQueues,
      total: mockQueues.length
    };
  }

  async getLocations() {
    return mockLocations;
  }

  async getSummaryTableData(date) {
    return [
      { location: 'Main Gate', count: 10, department: 'Administration' },
      { location: 'Library', count: 5, department: 'Student Affairs' }
    ];
  }

  async getReportedStudentsSummary() {
    return { total: 5, reported: 2 };
  }

  async getReportedStudentsList(page = 1, limit = 100, batch) {
    return {
      list: [],
      total: 0
    };
  }
}

export const queueCountService = new QueueCountService();
