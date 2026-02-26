import { mockQueues, mockUsers } from '../mocks/mockData';

class QueueDashboardService {
  getToken() { return 'demo-token'; }
  getDecodedToken() { return { counterId: 1, role: 'Admin' }; }
  getCounterId() { return 1; }
  getAuthHeaders() { return {}; }

  async createQueue(queueData) {
    return { success: true, message: 'Queue created (Demo Mode)' };
  }

  async getWaitingQueues() {
    return mockQueues.filter(q => q.status === 'waiting');
  }

  async getActiveQueues() {
    return mockQueues.filter(q => q.status === 'active');
  }

  async getActiveQueuesForDashboard() {
    return mockQueues.filter(q => q.status === 'active');
  }

  async getCompletedQueues() {
    return mockQueues.filter(q => q.status === 'completed');
  }

  async setQueueOn(id) {
    return { success: true };
  }

  async setQueueOff(id) {
    return { success: true };
  }

  async deleteQueue(id) {
    return { success: true };
  }

  async getDepartmentCounters() {
    return [
      { id: 1, name: 'Counter 1', department: 'Administration' },
      { id: 2, name: 'Counter 2', department: 'Student Affairs' }
    ];
  }

  async moveQueueToCounter(id, newCounterId) {
    return { success: true };
  }

  async getWaitingQueuesSpecial() {
    return this.getWaitingQueues();
  }

  async getActiveQueuesSpecial() {
    return this.getActiveQueues();
  }
}

export const queueDashboardService = new QueueDashboardService();
