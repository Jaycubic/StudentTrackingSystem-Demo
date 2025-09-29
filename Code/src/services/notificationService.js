// services/notificationService.js
import { authService } from './authService';

const notificationService = {
  getNotifications: async (params = {}) => {
    const user = authService.getCurrentUser();
    const defaultParams = { status: 1, ...params };
    if (user.role === 'RC' && !defaultParams.rcName) {
      defaultParams.rcName = user.username;
    }
    const query = new URLSearchParams(defaultParams).toString();
    const response = await fetch(`https://studenttracking.in:5173/api/flagged-students?${query}`, {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token')}`,
      },
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error('Failed to fetch flagged students');
    }
    const data = await response.json();
    return data;
  },

  getAllNotifications: async (params = {}) => {
    const user = authService.getCurrentUser();
    const defaultParams = { ...params };
    const query = new URLSearchParams(defaultParams).toString();
    const response = await fetch(`https://studenttracking.in:5173/api/flagged-students/all?${query}`, {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token')}`,
      },
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error('Failed to fetch all flagged students');
    }
    const data = await response.json();
    return data;
  },

  updateFlagged: async (id, data) => {
    const response = await fetch(`https://studenttracking.in:5173/api/flagged-students/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${localStorage.getItem('token')}`,
      },
      body: JSON.stringify(data),
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error('Failed to update flagged student');
    }
    return await response.json();
  },
};

export default notificationService;
