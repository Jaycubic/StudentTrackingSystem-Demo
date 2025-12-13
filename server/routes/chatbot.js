const express = require('express');
const router = express.Router();
const chatbotController = require('../controllers/chatbot_controller');

// Chatbot response management routes (CRUD for predefined responses)
router.get('/responses', chatbotController.getAllResponses);
router.post('/responses', chatbotController.createResponse);
router.get('/responses/:keyword', chatbotController.getResponseByKeyword);
router.put('/responses/:id', chatbotController.updateResponse);
router.delete('/responses/:id', chatbotController.deleteResponse);

// Conversation management routes (save/fetch chat history)
router.post('/conversations', chatbotController.saveConversation);
router.get('/conversations/:userId?', chatbotController.getConversationHistory);

// Main chatbot interaction route (processes user message via Python AI)
router.post('/message', chatbotController.getChatbotResponse);

// Optional: Proxy health check to Python service (for monitoring)
router.get('/health', async (req, res) => {
  try {
    const axios = require('axios');
    const response = await axios.get('http://localhost:5001/health');
    res.json(response.data);
  } catch (error) {
    res.status(500).json({ message: 'Python AI service unavailable', error: error.message });
  }
});

module.exports = router;