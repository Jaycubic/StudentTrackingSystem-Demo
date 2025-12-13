// controllers/chatbot_controller.js
const { ChatbotResponse, ChatbotConversation } = require('../models');
const axios = require('axios'); // Add axios for HTTP calls to Python service

const chatbotController = {
  // Get all chatbot responses
  async getAllResponses(req, res) {
    try {
      const responses = await ChatbotResponse.findAll();
      res.json(responses);
    } catch (error) {
      res.status(500).json({
        message: 'Error fetching chatbot responses',
        error: error.message
      });
    }
  },

  // Create a new chatbot response
  async createResponse(req, res) {
    try {
      const { keyword, response } = req.body;
     
      if (!keyword || !response) {
        return res.status(400).json({
          message: 'Missing required fields: keyword and response'
        });
      }
     
      const chatbotResponse = await ChatbotResponse.create({ keyword, response });
      res.status(201).json({
        message: 'Chatbot response created successfully',
        chatbotResponse
      });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({
          message: 'Response for this keyword already exists'
        });
      }
     
      console.error('Error creating chatbot response:', error);
      res.status(500).json({
        message: 'Error creating chatbot response',
        error: error.message
      });
    }
  },

  // Get response by keyword
  async getResponseByKeyword(req, res) {
    try {
      const { keyword } = req.params;
      const response = await ChatbotResponse.findOne({
        where: { keyword }
      });
     
      if (!response) {
        return res.status(404).json({
          message: 'Response not found for this keyword'
        });
      }
     
      res.json(response);
    } catch (error) {
      res.status(500).json({
        message: 'Error fetching chatbot response',
        error: error.message
      });
    }
  },

  // Update a chatbot response
  async updateResponse(req, res) {
    try {
      const { id } = req.params;
      const { keyword, response } = req.body;
     
      const chatbotResponse = await ChatbotResponse.findByPk(id);
     
      if (!chatbotResponse) {
        return res.status(404).json({
          message: 'Chatbot response not found'
        });
      }
     
      await chatbotResponse.update({ keyword, response });
      res.json({
        message: 'Chatbot response updated successfully'
      });
    } catch (error) {
      if (error.name === 'SequelizeUniqueConstraintError') {
        return res.status(400).json({
          message: 'Response for this keyword already exists'
        });
      }
     
      console.error('Error updating chatbot response:', error);
      res.status(500).json({
        message: 'Error updating chatbot response',
        error: error.message
      });
    }
  },

  // Delete a chatbot response
  async deleteResponse(req, res) {
    try {
      const { id } = req.params;
      const response = await ChatbotResponse.findByPk(id);
     
      if (!response) {
        return res.status(404).json({
          message: 'Chatbot response not found'
        });
      }
     
      await response.destroy();
      res.json({
        message: 'Chatbot response deleted successfully'
      });
    } catch (error) {
      res.status(500).json({
        message: 'Error deleting chatbot response',
        error: error.message
      });
    }
  },

  // Save a conversation message
  async saveConversation(req, res) {
    try {
      const { userId, message, sender } = req.body;
     
      if (!message || !sender) {
        return res.status(400).json({
          message: 'Missing required fields: message and sender'
        });
      }
     
      const conversation = await ChatbotConversation.create({
        userId,
        message,
        sender
      });
     
      res.status(201).json({
        message: 'Conversation saved successfully',
        conversation
      });
    } catch (error) {
      console.error('Error saving conversation:', error);
      res.status(500).json({
        message: 'Error saving conversation',
        error: error.message
      });
    }
  },

  // Get conversation history
  async getConversationHistory(req, res) {
    try {
      const { userId } = req.params;
      const conversations = await ChatbotConversation.findAll({
        where: userId ? { userId } : {},
        order: [['timestamp', 'ASC']]
      });
     
      res.json(conversations);
    } catch (error) {
      res.status(500).json({
        message: 'Error fetching conversation history',
        error: error.message
      });
    }
  },

  // Get chatbot response for a user message
  async getChatbotResponse(req, res) {
    try {
      const { message, userId } = req.body;
     
      if (!message) {
        return res.status(400).json({
          message: 'Message is required'
        });
      }
     
      // Save user message to DB
      await ChatbotConversation.create({
        userId,
        message,
        sender: 'user'
      });
     
      // Get response from Python AI service (enhanced to call actual endpoint)
      const aiResponseData = await getAIResponse(message, userId);
      const aiResponse = aiResponseData.message || aiResponseData;
     
      // Save bot response to DB
      await ChatbotConversation.create({
        userId,
        message: aiResponse,
        sender: 'bot'
      });
     
      res.json({ response: aiResponse, intent: aiResponseData.intent });
    } catch (error) {
      console.error('Error getting chatbot response:', error);
      res.status(500).json({
        message: 'Error getting chatbot response',
        error: error.message
      });
    }
  }
};

// Enhanced function to get response from Python AI service via HTTP
async function getAIResponse(message, userId) {
  try {
    const response = await axios.post('http://localhost:5001/chat', { 
      message, 
      user_id: userId 
    }, {
      timeout: 10000 // 10s timeout for AI processing
    });
    return response.data; // Returns { message, intent, confidence }
  } catch (error) {
    console.error('Error calling Python AI service:', error.message);
    // Fallback to simple keyword-based response (as before, but improved)
    return await fallbackAIResponse(message);
  }
}

// Improved fallback function (no DB dependency)
async function fallbackAIResponse(message) {
  const lowerCaseMessage = message.toLowerCase();
 
  if (lowerCaseMessage.includes('appointment') || lowerCaseMessage.includes('schedule')) {
    return { 
      message: 'You can schedule an appointment by visiting the appointments section.', 
      intent: 'appointment',
      confidence: 0.9 
    };
  }
 
  if (lowerCaseMessage.includes('hours') || lowerCaseMessage.includes('open')) {
    return { 
      message: 'Our infirmary is open Monday to Friday from 8:00 AM to 6:00 PM, and Saturday from 9:00 AM to 1:00 PM.', 
      intent: 'hours',
      confidence: 0.9 
    };
  }
 
  if (lowerCaseMessage.includes('emergency') || lowerCaseMessage.includes('urgent')) {
    return { 
      message: 'For emergencies, please go to the nearest emergency room immediately.', 
      intent: 'emergency',
      confidence: 0.9 
    };
  }
 
  if (lowerCaseMessage.includes('medicine') || lowerCaseMessage.includes('medication')) {
    return { 
      message: 'You can check medication availability in the inventory section.', 
      intent: 'medicine',
      confidence: 0.9 
    };
  }
 
  if (lowerCaseMessage.includes('doctor') || lowerCaseMessage.includes('physician')) {
    return { 
      message: 'Our infirmary has several qualified physicians. You can view our doctor profiles in the staff directory.', 
      intent: 'doctor',
      confidence: 0.9 
    };
  }
 
  return { 
    message: 'I\'m here to help with infirmary-related questions. You can ask about appointments, hours, services, or staff.', 
    intent: 'general',
    confidence: 0.7 
  };
}

module.exports = chatbotController;