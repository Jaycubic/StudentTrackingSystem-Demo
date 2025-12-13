"""
Python AI handler for FLAME University STS (Student Tracking System) chatbot.
Handles AI logic using transformers and langchain.
Enhanced with MySQL integration to query StudentData and NightoutLog tables for factual responses.
Uses zero-shot classification for intent detection.
Prioritizes raw SQL queries for student data, falls back to AI generation.
Updated for LangChain 0.3.x compatibility (uses LCEL).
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

# Updated Database configuration for STS
DB_CONFIG = {
    'host': 'localhost',
    'port': 3306,
    'user': 'root',
    'password': '',
    'database': 'studenttracking',
    'charset': 'utf8mb4',
    'autocommit': True
}

# STS context for prompts
STS_CONTEXT = """
You are the FLAME University Student Tracking System (STS) Assistant.
You help with:
1. Total student counts and breakdowns by batch, RC, gender, or home town.
2. Student details by CVUE number (e.g., name, batch, email, parents' contacts).
3. Night out/IN-OUT logs and last punch details.
4. General queries on student status, withdrawals, or reports.
Always be professional, helpful, and concise. Use data from the database accurately.
If no exact match, suggest refinements. Do not fabricate data.
"""

class STChatbotAI:
    def __init__(self):
        """Initialize the AI models, LangChain components, and DB connection."""
        self.intent_classifier = None
        self.llm_chain = None
        self.db_config = DB_CONFIG
        self._initialize_models()
    
    def _initialize_models(self):
        """Initialize the AI models and LangChain chain."""
        try:
            # Zero-shot intent classifier
            self.intent_classifier = pipeline(
                "zero-shot-classification",
                model="facebook/bart-large-mnli",
                device=0 if torch.cuda.is_available() else -1
            )
            
            # Text generation pipeline
            generator = pipeline(
                "text2text-generation",
                model="google/flan-t5-base",
                max_new_tokens=150,
                truncation=True,
                device=0 if torch.cuda.is_available() else -1
            )
            
            # Wrap in HuggingFacePipeline
            llm_pipeline = HuggingFacePipeline(pipeline=generator)
            
            # Prompt template
            prompt_template = PromptTemplate.from_template(
                "{context}\n\nUser: {message}\nAssistant:"
            )
            
            # LCEL chain
            self.llm_chain = (
                {"context": lambda _: STS_CONTEXT, "message": RunnablePassthrough()}
                | prompt_template
                | llm_pipeline
                | StrOutputParser()
            )
            
            print("STS AI models and LangChain chain initialized successfully")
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
    
    def query_student_data(self, query_type, params=None):
        """Execute raw SQL queries on StudentData table based on query_type."""
        conn = self.get_db_connection()
        if not conn:
            return None
        
        try:
            with conn.cursor(pymysql.cursors.DictCursor) as cursor:  # DictCursor for named fields
                if query_type == 'total_count':
                    cursor.execute("SELECT COUNT(*) as total FROM studentdata")
                    result = cursor.fetchone()
                    return f"Total students in STS: {result['total']}" if result else "No data available."
                
                elif query_type == 'by_batch':
                    batch = params.get('batch', '%') if params else '%'
                    cursor.execute(
                        "SELECT COUNT(*) as count, Batch FROM studentdata WHERE Batch LIKE %s GROUP BY Batch",
                        (batch,)
                    )
                    results = cursor.fetchall()
                    if results:
                        return "Students by batch: " + "; ".join([f"{r['Batch']}: {r['count']}" for r in results])
                    return "No students found for this batch."
                
                elif query_type == 'by_rc':
                    rc = params.get('rc', '%') if params else '%'
                    cursor.execute(
                        "SELECT COUNT(*) as count, `RC Name` as rc_name FROM studentdata WHERE `RC Name` LIKE %s GROUP BY `RC Name`",
                        (rc,)
                    )
                    results = cursor.fetchall()
                    if results:
                        return "Students by RC: " + "; ".join([f"{r['rc_name']}: {r['count']}" for r in results])
                    return "No students found for this RC."
                
                elif query_type == 'student_by_cvue':
                    cvue = params.get('cvue')
                    if not cvue:
                        return "Please provide a CVUE student number."
                    cursor.execute("""
                        SELECT `Student Name` as name, Batch, `Email ID` as email, Gender, HomeTown, 
                               `Father Name` as father, `Father Email ID` as father_email,
                               `Mother Name` as mother, `Mother Email ID` as mother_email
                        FROM studentdata WHERE `Student Cvue No.` = %s LIMIT 1
                    """, (cvue,))
                    result = cursor.fetchone()
                    if result:
                        return (f"Student Details (CVUE {cvue}): Name: {result['name']}, Batch: {result['Batch']}, "
                                f"Gender: {result['Gender']}, HomeTown: {result['HomeTown']}, "
                                f"Email: {result['email']}, Father: {result['father']} ({result['father_email']}), "
                                f"Mother: {result['mother']} ({result['mother_email']})")
                    return f"No student found with CVUE number {cvue}."
                
                elif query_type == 'nightout_by_student':
                    cvue = params.get('cvue')
                    if not cvue:
                        return "Please provide a CVUE student number for night out logs."
                    cursor.execute("""
                        SELECT `CVUE Student Number` as cvue, `Student Name` as name, `IN-OUT` as in_out,
                               `Last Punch Date` as last_punch, DeviceName
                        FROM NightoutLogs WHERE `CVUE Student Number` = %s ORDER BY `Last Punch Date` DESC LIMIT 5
                    """, (cvue,))
                    results = cursor.fetchall()
                    if results:
                        return "Recent Night Out Logs: " + "; ".join([
                            f"{r['name']} ({r['cvue']}): {r['in_out']} on {r['last_punch']} via {r['DeviceName']}" 
                            for r in results
                        ])
                    return f"No night out logs for CVUE {cvue}."
                
                # Add more query_types as needed
                else:
                    return None
        except Exception as e:
            print(f"Error querying StudentData: {e}")
            return None
        finally:
            conn.close()
    
    def classify_intent(self, message):
        """Classify intent using zero-shot classification."""
        if not self.intent_classifier:
            return self._keyword_fallback_intent(message)
        
        try:
            candidate_labels = [
                "student_count", "student_info", "nightout", "batch_query", "rc_query", "general"
            ]
            result = self.intent_classifier(message, candidate_labels)
            return result['labels'][0]
        except Exception as e:
            print(f"Error classifying intent: {e}")
            return self._keyword_fallback_intent(message)
    
    def _keyword_fallback_intent(self, message):
        """Keyword fallback for STS intents."""
        message_lower = message.lower()
        intents_keywords = {
            "student_count": ["total students", "how many", "count", "number of"],
            "student_info": ["student number", "cvue", "details", "name of student"],
            "nightout": ["night out", "in out", "punch", "log"],
            "batch_query": ["batch", "year"],
            "rc_query": ["rc", "residential"],
            "general": ["hello", "hi", "help", "sts"]
        }
        for intent, keywords in intents_keywords.items():
            if any(keyword in message_lower for keyword in keywords):
                return intent
        return "general"
    
    def generate_response(self, message, intent):
        """Generate response: Prioritize DB query, then AI via LangChain."""
        # Extract params from message for queries (simple regex/keyword extraction)
        params = {}
        if 'cvue' in message.lower() or 'student number' in message.lower():
            # Extract number, e.g., "240951"
            import re
            cvue_match = re.search(r'\b\d{6}\b', message)  # Assuming 6-digit CVUE
            if cvue_match:
                params['cvue'] = int(cvue_match.group())
        
        if intent in ['student_count', 'batch_query', 'rc_query', 'student_info', 'nightout']:
            db_response = self.query_student_data(intent.replace('_query', ''), params)
            if db_response:
                print(f"Using DB query response for intent: {intent}")
                return db_response
        
        # Fallback to AI if no DB match or general
        if not self.llm_chain:
            return self._get_hardcoded_fallback(intent)
        
        try:
            response_text = self.llm_chain.invoke(message)
            if "Assistant:" in response_text:
                response_text = response_text.split("Assistant:")[-1].strip()
            print(f"Generated AI response for intent: {intent}")
            return response_text.strip() if response_text.strip() else self._get_hardcoded_fallback(intent)
        except Exception as e:
            print(f"Error generating response: {e}")
            return self._get_hardcoded_fallback(intent)
    
    def _get_hardcoded_fallback(self, intent):
        """Hardcoded fallback for STS."""
        responses = {
            "student_count": "I can query total students or by batch/RC. Ask specifically, e.g., 'How many in Batch 2025?'",
            "student_info": "Provide a CVUE number for student details, e.g., 'Student with 240951'.",
            "nightout": "Ask for night out logs by CVUE, e.g., 'Night out for 240951'.",
            "batch_query": "Specify a batch for counts, e.g., 'Students in Batch 2024'.",
            "rc_query": "Specify an RC for counts, e.g., 'Students in RC Alpha'.",
            "general": "Hi! I'm the FLAME STS Assistant. Ask about student counts, details by CVUE, night outs, or batches/RCs."
        }
        return responses.get(intent, responses["general"])
    
    def process_message(self, message):
        """Process a user message: classify, generate, return structured response."""
        intent = self.classify_intent(message)
        response = self.generate_response(message, intent)
        confidence = 0.8 if intent != "general" else 0.6
        
        return {
            "message": response,
            "intent": intent,
            "confidence": confidence
        }

# Initialize the AI handler
sts_ai = STChatbotAI()

@app.route('/health', methods=['GET'])
def health_check():
    """Health check endpoint (includes DB connectivity test)."""
    try:
        conn = sts_ai.get_db_connection()
        if conn:
            conn.close()
            db_status = "connected"
        else:
            db_status = "failed"
        return jsonify({
            "status": "healthy", 
            "service": "FLAME STS Chatbot AI",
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
       
        result = sts_ai.process_message(message)
       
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
       
        intent = sts_ai.classify_intent(message)
       
        return jsonify({"intent": intent})
    except Exception as e:
        print(f"Error classifying intent: {e}")
        return jsonify({"error": "Internal server error"}), 500

if __name__ == '__main__':
    # Run the Flask app
    app.run(host='0.0.0.0', port=5001, debug=True)