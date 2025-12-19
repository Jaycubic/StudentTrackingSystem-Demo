// controllers/chatbot_controller.js
const { ChatbotResponse } = require('../models');
const axios = require('axios');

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

  // Save a conversation message - DEPRECATED
  async saveConversation(req, res) {
    return res.status(410).json({
      message: 'Conversation saving to DB deprecated. Use frontend localStorage.'
    });
  },

  // Get conversation history - DEPRECATED
  async getConversationHistory(req, res) {
    return res.status(410).json({
      message: 'Conversation history from DB deprecated. Use frontend localStorage.'
    });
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
    
      console.log('[Proxy to Python] message:', message);
    
      // Proxy to Python AI service
      const aiResponseData = await getAIResponse(message, userId || 'default');
      const aiResponse = aiResponseData.response || aiResponseData.message || aiResponseData;
    
      res.json({ 
        response: aiResponse, 
        intent: aiResponseData.intent || 'general' 
      });
    } catch (error) {
      console.error('Error getting chatbot response:', error);
      res.status(500).json({
        message: 'STS AI temporarily unavailable. Try: Ask about student counts, details by CVUE, or night out logs.'
      });
    }
  }
};

// Proxy function to Python service
async function getAIResponse(message, session_id) {
  try {
    const response = await axios.post('http://localhost:5001/chat', {
      message,
      session_id
    }, {
      timeout: 60000  // 60s timeout
    });
    return response.data;
  } catch (error) {
    console.error('Error calling Python AI service:', error.message);
    // Fallback to STS-focused keyword response
    return await fallbackAIResponse(message);
  }
}

// STS-focused fallback
async function fallbackAIResponse(message) {
  const lowerCaseMessage = message.toLowerCase();
  if (lowerCaseMessage.includes('total students') || lowerCaseMessage.includes('how many')) {
    return {
      message: 'I can help query the total number of students from our STS database. Please provide more details like batch or RC.',
      intent: 'student_count',
      confidence: 0.9
    };
  }
  if (lowerCaseMessage.includes('student number') || lowerCaseMessage.includes('cvue')) {
    return {
      message: 'Enter the student CVUE number (e.g., 240951) for details like name, batch, and hometown.',
      intent: 'student_info',
      confidence: 0.9
    };
  }
  if (lowerCaseMessage.includes('night out') || lowerCaseMessage.includes('in out')) {
    return {
      message: 'Night out logs are tracked in STS. Provide a CVUE for recent IN/OUT status.',
      intent: 'nightout',
      confidence: 0.9
    };
  }
  if (lowerCaseMessage.includes('batch') || lowerCaseMessage.includes('rc')) {
    return {
      message: 'I can fetch batch or RC-wise student counts. Specify the batch year or RC name.',
      intent: 'student_count',
      confidence: 0.9
    };
  }
  return {
    message: 'Hi! I\'m the FLAME University STS Assistant. Ask about student counts, details by CVUE number, night out logs, or batches/RCs.',
    intent: 'general',
    confidence: 0.7
  };
}

module.exports = chatbotController;