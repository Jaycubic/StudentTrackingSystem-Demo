// services/nightoutService.js
import axios from 'axios';

const API_BASE = process.env.REACT_APP_API_BASE || 'https://studenttracking.in:5173/api';

class NightoutService {
  getAuthHeaders() {
    const token = localStorage.getItem('token');
    return { Authorization: `Bearer ${token || ''}` };
  }

  async getLogs(page = 1, limit = 100, q = '') {
    try {
      const resp = await axios.get(`${API_BASE}/nightout/logs`, {
        params: { page, limit, q },
        headers: this.getAuthHeaders()
      });
      return resp.data;
    } catch (err) {
      console.error('getLogs error', err);
      throw err;
    }
  }

  async sendEmails(ids = []) {
    try {
      const resp = await axios.post(`${API_BASE}/nightout/send-emails`, { ids }, {
        headers: this.getAuthHeaders()
      });
      return resp.data;
    } catch (err) {
      console.error('sendEmails error', err);
      throw err;
    }
  }

  // optional convenience
  async processNow() {
    const resp = await axios.post(`${API_BASE}/nightout/process-now`, {}, { headers: this.getAuthHeaders() });
    return resp.data;
  }
}

export const nightoutService = new NightoutService();
export default nightoutService;
