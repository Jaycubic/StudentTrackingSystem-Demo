// services/ChatbotService.js
import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/api/chatbot';

class ChatbotService {
  getAuthHeaders() {
    const token = localStorage.getItem('token');
    if (!token) {
      console.warn('No token found in localStorage');
    }
    return { Authorization: `Bearer ${token}` };
  }

  async sendMessage(message, userId) {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.post(`${API_URL}/message`, { message, userId }, { headers });
      return response.data;
    } catch (error) {
      console.error('Error sending message to chatbot:', error.response?.data || error.message);
      throw error;
    }
  }

  async getConversationHistory(userId) {
    const headers = this.getAuthHeaders();
    try {
      const response = await axios.get(`${API_URL}/conversations/${userId}`, { headers });
      return response.data;
    } catch (error) {
      console.error('Error fetching conversation history:', error.response?.data || error.message);
      throw error;
    }
  }
}

export const chatbotService = new ChatbotService();