const express = require("express");
const router = express.Router();
const {
  getAllResponses,
  createResponse,
  getResponseByKeyword,
  updateResponse,
  deleteResponse,
  getChatbotResponse,
  saveConversation,
  getConversationHistory,
} = require("../controllers/chatbot_controller");
const axios = require('axios');

// Chat routes
router.post("/message", getChatbotResponse);  // Main interaction: POST /api/chatbot/message
router.post("/chat/new", (req, res) => {
  // Proxy to Python for session reset
  axios.post('http://localhost:5001/chat/new', req.body)
    .then(response => res.json(response.data))
    .catch(error => res.status(500).json({ message: 'Session reset failed' }));
});

// CRUD for predefined responses (backup)
router.get("/responses", getAllResponses);
router.post("/responses", createResponse);
router.get("/responses/:keyword", getResponseByKeyword);
router.put("/responses/:id", updateResponse);
router.delete("/responses/:id", deleteResponse);

// Deprecated endpoints
router.post("/conversations", saveConversation);
router.get("/conversations/:userId", getConversationHistory);

// Proxy health check to Python
router.get("/health", async (req, res) => {
  try {
    const response = await axios.get('http://localhost:5001/health');
    res.json(response.data);
  } catch (error) {
    res.status(503).json({ status: 'unhealthy', message: 'Python service unavailable' });
  }
});

module.exports = router;