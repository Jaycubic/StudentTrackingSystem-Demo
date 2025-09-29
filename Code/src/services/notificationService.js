// services/notificationService.js
import { authService } from './authService';

const notificationService = {
  getNotifications: async () => {
    const user = authService.getCurrentUser();
    let query = 'status=1';
    if (user.role === 'RC') {
      query += `&rcName=${encodeURIComponent(user.username)}`;
    }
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
    return data.flagged;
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
