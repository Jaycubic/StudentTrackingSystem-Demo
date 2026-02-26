// services/ChatbotService.js
import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/api/chatbot';

class ChatbotService {
  async sendMessage(message, userId) {
    return { 
      reply: `Demo Mode: I am a simulated chatbot. You said: "${message}". In the real version, I would be connected to an AI engine.` 
    };
  }

  async newSession(sessionId) {
    return { message: 'New demo session started', session_id: sessionId };
  }
}

export const chatbotService = new ChatbotService();