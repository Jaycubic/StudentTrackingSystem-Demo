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

  async createQueue(queueData) {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.post(API_URL, queueData, { headers });
      return response.data;
    } catch (error) {
      console.error('Error creating queue:', error.response?.data || error.message);
      throw error;
    }
  }

  async getWaitingQueues() {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.get(`${API_URL}/waiting`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching waiting queues:', error.response?.data || error.message);
      throw error;
    }
  }

  async getActiveQueues() {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.get(`${API_URL}/active`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching active queues:', error.response?.data || error.message);
      throw error;
    }
  }

  async getActiveQueuesForDashboard() {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.get(`${API_URL}/active-dashboard`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching active queues for dashboard:', error.response?.data || error.message);
      throw error;
    }
  }

  async getCompletedQueues() {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.get(`${API_URL}/completed`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching completed queues:', error.response?.data || error.message);
      throw error;
    }
  }

  async setQueueOn(id) {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.put(`${API_URL}/${id}/on`, {}, { headers });
      return response.data;
    } catch (error) {
      console.error(`Error setting queue ${id} to ON:`, error.response?.data || error.message);
      throw error;
    }
  }

  async setQueueOff(id) {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.put(`${API_URL}/${id}/off`, {}, { headers });
      return response.data;
    } catch (error) {
      console.error(`Error setting queue ${id} to OFF:`, error.response?.data || error.message);
      throw error;
    }
  }

  async deleteQueue(id) {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.delete(`${API_URL}/${id}`, { headers });
      return response.data;
    } catch (error) {
      console.error(`Error deleting queue ${id}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async getDepartmentCounters() {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.get(`${API_URL}/counters`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching department counters:', error.response?.data || error.message);
      throw error;
    }
  }

  async moveQueueToCounter(id, newCounterId) {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.put(`${API_URL}/${id}/move`, { newCounterId }, { headers });
      return response.data;
    } catch (error) {
      console.error(`Error moving queue ${id} to counter ${newCounterId}:`, error.response?.data || error.message);
      throw error;
    }
  }

  async getWaitingQueuesSpecial() {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.get(`${API_URL}/waiting-special`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching special waiting queues:', error.response?.data || error.message);
      throw error;
    }
  }

  async getActiveQueuesSpecial() {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.get(`${API_URL}/active-special`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching special active queues:', error.response?.data || error.message);
      throw error;
    }
  }
}

export const queueDashboardService = new QueueDashboardService();
