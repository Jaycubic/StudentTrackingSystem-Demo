const express = require("express");
const router = express.Router();
const {
  getAllResponses,
  createResponse,
  getResponseByKeyword,
  updateResponse,
  deleteResponse,
  // getChatbotResponse,  // Comment out if proxying inline
  saveConversation,
  getConversationHistory,
} = require("../controllers/chatbot_controller");
const axios = require('axios');

// Helper to proxy to Python with token forwarding
const proxyToPython = async (pythonEndpoint, body, req) => {
  const token = req.headers.authorization;  // Extract from incoming request (Bearer <token>)
  if (!token) {
    throw new Error('No authorization token provided');
  }
  try {
    const response = await axios.post(`http://localhost:5001${pythonEndpoint}`, body, {
      headers: {
        'Authorization': token,  // Forward token to Python
        'Content-Type': 'application/json'
      },
      timeout: 60000  // 10s timeout
    });
    return response.data;
  } catch (error) {
    console.error(`Proxy error to Python ${pythonEndpoint}:`, error.response?.data || error.message);
    throw error;
  }
};

// Chat routes (proxy with token)
router.post("/message", async (req, res) => {
  try {
    // Proxy to Python /chat (main chat endpoint)
    const response = await proxyToPython('/chat', req.body, req);
    res.json(response);
  } catch (error) {
    res.status(error.response?.status || 500).json({ 
      message: 'Chat processing failed', 
      error: error.response?.data || error.message 
    });
  }
});

router.post("/chat/new", async (req, res) => {
  try {
    // Proxy to Python /chat/new (session reset)
    const response = await proxyToPython('/chat/new', req.body, req);
    res.json(response);
  } catch (error) {
    res.status(error.response?.status || 500).json({ message: 'Session reset failed' });
  }
});

// CRUD for predefined responses (backup) - these don't need proxy/token for Python
router.get("/responses", getAllResponses);
router.post("/responses", createResponse);
router.get("/responses/:keyword", getResponseByKeyword);
router.put("/responses/:id", updateResponse);
router.delete("/responses/:id", deleteResponse);

// Deprecated endpoints
router.post("/conversations", saveConversation);
router.get("/conversations/:userId", getConversationHistory);

// Proxy health check to Python (no token needed for health)
router.get("/health", async (req, res) => {
  try {
    const response = await axios.get('http://localhost:5001/health');
    res.json(response.data);
  } catch (error) {
    res.status(503).json({ status: 'unhealthy', message: 'Python service unavailable' });
  }
});

module.exports = router;