// services/autoSwitchService.js
import axios from 'axios';

const API_BASE = process.env.REACT_APP_API_BASE || 'https://studenttracking.in:5173/api';

class AutoSwitchService {
  async getSwitch() {
    return { status: true }; // Default to true for demo
  }

  async toggleSwitch(status) {
    return { success: true, status };
  }
}

export const autoSwitchService = new AutoSwitchService();
export default autoSwitchService;