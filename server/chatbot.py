"""
Python AI handler for the infirmary chatbot
This module handles the AI logic using transformers and langchain.
Enhanced with MySQL database integration for response retrieval and verification.
Uses zero-shot classification for better intent detection.
Fetches responses from DB first, falls back to AI generation.
Updated for LangChain 0.3.x compatibility (uses LCEL instead of deprecated LLMChain).
"""

import os
import json
import pymysql  # pip install pymysql
from flask import Flask, request, jsonify
from transformers import pipeline
from langchain_core.prompts import PromptTemplate  # Updated import
from langchain_huggingface import HuggingFacePipeline  # Updated for HF integration
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnablePassthrough
import torch

# Initialize Flask app
app = Flask(__name__)

# Database configuration (from provided credentials)
DB_CONFIG = {
    'host': 'localhost',
    'port': 3306,
    'user': 'root',
    'password': '',
    'database': 'Infirmary',
    'charset': 'utf8mb4',
    'autocommit': True
}

# Infirmary context for prompts
INFIRMARY_CONTEXT = """
You are an infirmary assistant for a healthcare facility.
You help with:
1. Appointment scheduling and information
2. Operating hours and services
3. Emergency procedures
4. Medicine and inventory information
5. Doctor and staff information
6. General health inquiries
Always be professional, helpful, and concise in your responses.
Never provide medical advice that should come from a qualified physician.
For emergencies, always direct users to call 911 or go to the nearest emergency room.
"""

class InfirmaryChatbotAI:
    def __init__(self):
        """Initialize the AI models, LangChain components, and DB connection pool."""
        self.intent_classifier = None
        self.llm_chain = None
        self.db_config = DB_CONFIG
        self._initialize_models()
    
    def _initialize_models(self):
        """Initialize the AI models and LangChain chain."""
        try:
            # Zero-shot intent classifier (more accurate than keyword fallback)
            self.intent_classifier = pipeline(
                "zero-shot-classification",
                model="facebook/bart-large-mnli",
                device=0 if torch.cuda.is_available() else -1
            )
            
            # Text generation pipeline wrapped for LangChain
            generator = pipeline(
                "text2text-generation",
                model="google/flan-t5-base",  # Upgraded from small for better quality
                max_new_tokens=150,  # Updated param for newer transformers
                truncation=True,
                device=0 if torch.cuda.is_available() else -1
            )
            
            # Wrap in HuggingFacePipeline for LangChain
            llm_pipeline = HuggingFacePipeline(pipeline=generator)
            
            # Prompt template for generation (updated import)
            prompt_template = PromptTemplate.from_template(
                "{context}\n\nUser: {message}\nAssistant:"
            )
            
            # Create LCEL chain (replaces deprecated LLMChain)
            self.llm_chain = (
                {"context": lambda _: INFIRMARY_CONTEXT, "message": RunnablePassthrough()}
                | prompt_template
                | llm_pipeline
                | StrOutputParser()
            )
            
            print("AI models and LangChain chain initialized successfully")
        except Exception as e:
            print(f"Error initializing AI models: {e}")
            self.intent_classifier = None
            self.llm_chain = None
    
    def get_db_connection(self):
        """Get a database connection."""
        try:
            return pymysql.connect(**self.db_config)
        except Exception as e:
            print(f"Error connecting to database: {e}")
            return None
    
    def get_response_from_db(self, intent):
        """Fetch response from ChatbotResponse table based on intent (keyword). 
        Assumes table name 'ChatbotResponses' (adjust if different based on Sequelize config).
        """
        conn = self.get_db_connection()
        if not conn:
            return None
        
        try:
            with conn.cursor() as cursor:
                # Query for exact keyword match; fallback to partial if needed
                cursor.execute(
                    "SELECT response FROM ChatbotResponses WHERE keyword = %s LIMIT 1",
                    (intent,)
                )
                result = cursor.fetchone()
                return result[0] if result else None
        except Exception as e:
            print(f"Error querying DB for response: {e}")
            return None
        finally:
            conn.close()
    
    def classify_intent(self, message):
        """Classify intent using zero-shot classification."""
        if not self.intent_classifier:
            # Fallback to keyword-based
            return self._keyword_fallback_intent(message)
        
        try:
            candidate_labels = [
                "appointment", "hours", "emergency", "medicine", "doctor", "general"
            ]
            result = self.intent_classifier(message, candidate_labels)
            return result['labels'][0]
        except Exception as e:
            print(f"Error classifying intent: {e}")
            return self._keyword_fallback_intent(message)
    
    def _keyword_fallback_intent(self, message):
        """Simple keyword fallback for intent."""
        message_lower = message.lower()
        intents_keywords = {
            "appointment": ["schedule", "book", "appointment", "visit"],
            "hours": ["hours", "open", "close", "time"],
            "emergency": ["emergency", "urgent", "help", "immediate"],
            "medicine": ["medicine", "medication", "drug", "prescription"],
            "doctor": ["doctor", "physician", "nurse", "staff"],
            "general": ["hello", "hi", "hey", "information"]
        }
        for intent, keywords in intents_keywords.items():
            if any(keyword in message_lower for keyword in keywords):
                return intent
        return "general"
    
    def generate_response(self, message, intent):
        """Generate response: Prioritize DB, then AI via LangChain."""
        # First, check DB for verified response
        db_response = self.get_response_from_db(intent)
        if db_response:
            print(f"Using DB response for intent: {intent}")
            return db_response
        
        # Fallback to AI generation if no DB match
        if not self.llm_chain:
            return self._get_hardcoded_fallback(intent)
        
        try:
            # Generate via LangChain LCEL
            response_text = self.llm_chain.invoke(message)
            
            # Clean response
            if "Assistant:" in response_text:
                response_text = response_text.split("Assistant:")[-1].strip()
            
            print(f"Generated AI response for intent: {intent}")
            return response_text.strip() if response_text.strip() else self._get_hardcoded_fallback(intent)
        except Exception as e:
            print(f"Error generating response: {e}")
            return self._get_hardcoded_fallback(intent)
    
    def _get_hardcoded_fallback(self, intent):
        """Hardcoded fallback (used only if DB and AI fail)."""
        responses = {
            "appointment": "You can schedule an appointment by visiting the appointments section or calling our infirmary directly.",
            "hours": "Our infirmary is open Monday to Friday from 8:00 AM to 6:00 PM, and Saturday from 9:00 AM to 1:00 PM.",
            "emergency": "For emergencies, please call 911 or go to the nearest emergency room immediately.",
            "medicine": "You can check medication availability in the inventory section or ask at the front desk.",
            "doctor": "Our infirmary has several qualified physicians. You can view our doctor profiles in the staff directory.",
            "general": "I'm here to help with infirmary-related questions. You can ask about appointments, hours, services, or staff."
        }
        return responses.get(intent, responses["general"])
    
    def process_message(self, message):
        """Process a user message: classify, generate, return structured response."""
        intent = self.classify_intent(message)
        response = self.generate_response(message, intent)
        
        # Placeholder confidence; in production, compute from classifier scores
        confidence = 0.8 if intent != "general" else 0.6
        
        return {
            "message": response,
            "intent": intent,
            "confidence": confidence
        }

# Initialize the AI handler
chatbot_ai = InfirmaryChatbotAI()

@app.route('/health', methods=['GET'])
def health_check():
    """Health check endpoint (includes DB connectivity test)."""
    try:
        conn = chatbot_ai.get_db_connection()
        if conn:
            conn.close()
            db_status = "connected"
        else:
            db_status = "failed"
        return jsonify({
            "status": "healthy", 
            "service": "Infirmary Chatbot AI",
            "db_status": db_status
        })
    except Exception as e:
        return jsonify({"status": "unhealthy", "error": str(e)}), 500

@app.route('/chat', methods=['POST'])
def chat():
    """Main chat endpoint: processes message and returns AI response."""
    try:
        data = request.get_json()
        message = data.get('message', '')
        user_id = data.get('user_id', None)
       
        if not message:
            return jsonify({"error": "Message is required"}), 400
       
        result = chatbot_ai.process_message(message)
       
        return jsonify(result)
    except Exception as e:
        print(f"Error processing chat request: {e}")
        return jsonify({"error": "Internal server error"}), 500

@app.route('/intent', methods=['POST'])
def classify_intent():
    """Endpoint to classify intent of a message."""
    try:
        data = request.get_json()
        message = data.get('message', '')
       
        if not message:
            return jsonify({"error": "Message is required"}), 400
       
        intent = chatbot_ai.classify_intent(message)
       
        return jsonify({"intent": intent})
    except Exception as e:
        print(f"Error classifying intent: {e}")
        return jsonify({"error": "Internal server error"}), 500

if __name__ == '__main__':
    # Run the Flask app (ensure pymysql is installed: pip install pymysql)
    # For production, use gunicorn or similar
    app.run(host='0.0.0.0', port=5001, debug=True)