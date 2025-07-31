// src/services/QueueDashboardService.js
import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/api/queue-dashboard';

class QueueDashboardService {
  getAuthHeaders() {
    const token = localStorage.getItem('token');
    if (!token) {
      console.warn('No token found in localStorage');
    }
    return { Authorization: `Bearer ${token}` };
  }

  // decode counterId from JWT payload
  getCounterIdFromToken() {
    const token = localStorage.getItem('token');
    if (!token) return null;
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      return payload.counterId || null;
    } catch (e) {
      console.error('Failed to parse token payload', e);
      return null;
    }
  }

  async createQueue(queueData) {
    const headers = this.getAuthHeaders();
    return (await axios.post(API_URL, queueData, { headers })).data;
  }

  async getWaitingQueues() {
    const headers = this.getAuthHeaders();
    return (await axios.get(`${API_URL}/waiting`, { headers })).data;
  }

  async getActiveQueues() {
    const headers = this.getAuthHeaders();
    return (await axios.get(`${API_URL}/active`, { headers })).data;
  }

  async getActiveQueuesForDashboard() {
    const headers = this.getAuthHeaders();
    return (await axios.get(`${API_URL}/active-dashboard`, { headers })).data;
  }

  async getCompletedQueues() {
    const headers = this.getAuthHeaders();
    return (await axios.get(`${API_URL}/completed`, { headers })).data;
  }

  async setQueueOn(id) {
    const headers = this.getAuthHeaders();
    return (await axios.put(`${API_URL}/${id}/on`, {}, { headers })).data;
  }

  async setQueueOff(id) {
    const headers = this.getAuthHeaders();
    return (await axios.put(`${API_URL}/${id}/off`, {}, { headers })).data;
  }

  async deleteQueue(id) {
    const headers = this.getAuthHeaders();
    return (await axios.delete(`${API_URL}/${id}`, { headers })).data;
  }

  async getDepartmentCounters() {
    const headers = this.getAuthHeaders();
    return (await axios.get(`${API_URL}/counters`, { headers })).data;
  }

  async moveQueueToCounter(id, newCounterId) {
    const headers = this.getAuthHeaders();
    return (await axios.put(`${API_URL}/${id}/move`, { newCounterId }, { headers })).data;
  }

  async getWaitingQueuesSpecial() {
    const headers = this.getAuthHeaders();
    return (await axios.get(`${API_URL}/waiting-special`, { headers })).data;
  }

  async getActiveQueuesSpecial() {
    const headers = this.getAuthHeaders();
    return (await axios.get(`${API_URL}/active-special`, { headers })).data;
  }
}

export const queueDashboardService = new QueueDashboardService();
