// services/autoSwitchService.js
import axios from 'axios';

const API_BASE = process.env.REACT_APP_API_BASE || 'https://studenttracking.in:5173/api';

class AutoSwitchService {
  getAuthHeaders() {
    const token = localStorage.getItem('token');
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
  }

  async getSwitch() {
    try {
      const resp = await axios.get(`${API_BASE}/auto-nightout/switch`, {
        headers: this.getAuthHeaders()
      });
      return resp.data;
    } catch (err) {
      console.error('getSwitch error', err);
      throw new Error(err.response?.data?.message || err.message || 'Failed to fetch switch status');
    }
  }

  async toggleSwitch(status) {
    try {
      const resp = await axios.post(`${API_BASE}/auto-nightout/switch/toggle`, { status }, {
        headers: this.getAuthHeaders()
      });
      return resp.data;
    } catch (err) {
      console.error('toggleSwitch error', err);
      throw new Error(err.response?.data?.message || err.message || 'Failed to toggle switch');
    }
  }
}

export const autoSwitchService = new AutoSwitchService();
export default autoSwitchService;