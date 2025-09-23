// services/nightoutService.js
import axios from 'axios';

const API_BASE = process.env.REACT_APP_API_BASE || 'https://studenttracking.in:5173/api';

class NightoutService {
  getAuthHeaders() {
    const token = localStorage.getItem('token');
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
  }

  async getLogs(page = 1, limit = 20, q = '', batch = '', gender = '', rc = '') {
    try {
      const params = { page, limit };
      if (q) params.q = q;
      if (batch) params.batch = batch;
      if (gender) params.gender = gender;
      if (rc) params.rc = rc;
      const resp = await axios.get(`${API_BASE}/nightout/logs`, {
        params,
        headers: this.getAuthHeaders()
      });
      return resp.data;
    } catch (err) {
      console.error('getLogs error', err);
      throw new Error(err.response?.data?.message || err.message || 'Failed to fetch logs');
    }
  }

  async sendEmails(ids = []) {
    try {
      const token = localStorage.getItem('token');
      if (!token) throw new Error('No authentication token found');
      const parsed = Array.isArray(ids) ? ids.map(i => parseInt(i, 10)).filter(Boolean) : [];
      if (parsed.length === 0) throw new Error('No IDs provided');
      const resp = await axios.post(`${API_BASE}/nightout/send-emails`, { ids: parsed }, {
        headers: this.getAuthHeaders()
      });
      return resp.data;
    } catch (err) {
      console.error('sendEmails error', err);
      throw new Error(err.response?.data?.message || err.message || 'Failed to enqueue emails');
    }
  }

  async processNow() {
    try {
      const resp = await axios.post(`${API_BASE}/nightout/process-now`, {}, { headers: this.getAuthHeaders() });
      return resp.data;
    } catch (err) {
      console.error('processNow error', err);
      throw new Error(err.response?.data?.message || err.message || 'Failed to trigger processing');
    }
  }
}

export const nightoutService = new NightoutService();
export default nightoutService;
