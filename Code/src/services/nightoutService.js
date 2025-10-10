// services/nightoutService.js
import axios from 'axios';

const API_BASE = process.env.REACT_APP_API_BASE || 'https://studenttracking.in:5173/api';

class NightoutService {
  getAuthHeaders() {
    const token = localStorage.getItem('token');
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
  }

  async getLogs(page = 1, limit = 20, q = '', batch = '', rc = '', emailStatus = '') {
    try {
      const params = { page, limit };
      if (q) params.q = q;
      if (batch) params.batch = batch;
      if (rc) params.rc = rc;
      if (emailStatus) params.emailStatus = emailStatus;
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

  async downloadEmailLogs() {
    try {
      const resp = await axios.get(`${API_BASE}/nightout/email-logs-export`, {
        headers: this.getAuthHeaders(),
        responseType: 'blob'
      });

      // Check if response is JSON (e.g., error message)
      const contentType = resp.headers['content-type'];
      if (contentType.includes('json')) {
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const json = JSON.parse(reader.result);
            throw new Error(json.message || 'No email have been sent yet for current NightoutProcess');
          } catch (e) {
            throw new Error('Failed to parse error response');
          }
        };
        reader.readAsText(resp.data);
        return; // Will throw in onload
      }

      // Otherwise, it's the Excel file; trigger download
      const url = window.URL.createObjectURL(new Blob([resp.data]));
      const link = document.createElement('a');
      link.href = url;
      const filename = resp.headers['content-disposition']?.split('filename=')[1]?.replace(/"/g, '') || 'email_logs.xlsx';
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      return { success: true };
    } catch (err) {
      console.error('downloadEmailLogs error', err);
      throw new Error(err.message || 'No email logs detail available for existing Students in the Nightoutlogs');
    }
  }
}

export const nightoutService = new NightoutService();
export default nightoutService;
