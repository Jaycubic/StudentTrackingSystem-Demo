import os
import json
import pymysql
from flask import Flask, request, jsonify
from langchain_openai import ChatOpenAI
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_chroma import Chroma
from langchain_core.prompts import PromptTemplate
from langchain_core.runnables import RunnablePassthrough
from langchain_core.output_parsers import StrOutputParser
import re

# Initialize Flask app
app = Flask(__name__)

# STS Database configuration
DB_CONFIG = {
    'host': 'localhost',
    'port': 3306,
    'user': 'root',
    'password': '',
    'database': 'studenttracking',
    'charset': 'utf8mb4',
    'autocommit': True
}

# Configuration for OpenRouter and Vector DB
OPENROUTER_API_KEY = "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"
OPENROUTER_MODEL = "nvidia/nemotron-3-nano-30b-a3b:free"
VECTOR_DB_DIR = "./vector_db"
EMBEDDING_MODEL_NAME = "all-MiniLM-L6-v2"

class STChatbotAI:
    def __init__(self):
        """Initialize AI with OpenRouter, Vector Store, and SQL."""
        self.llm = None
        self.vector_store = None
        self._initialize_resources()
        
    def _initialize_resources(self):
        try:
            # 1. Initialize OpenRouter LLM
            self.llm = ChatOpenAI(
                model=OPENROUTER_MODEL,
                openai_api_key=OPENROUTER_API_KEY,
                openai_api_base="https://openrouter.ai/api/v1",
                temperature=0.2
            )
            print("OpenRouter LLM initialized.")

            # 2. Initialize Vector Store (Chroma)
            # Only if the builder has created it, otherwise it might be empty
            try:
                embeddings = HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL_NAME)
                self.vector_store = Chroma(
                    persist_directory=VECTOR_DB_DIR,
                    embedding_function=embeddings
                )
                print("Vector Store initialized.")
            except Exception as v_err:
                print(f"Vector Store init warning (run builder first): {v_err}")
                self.vector_store = None

        except Exception as e:
            print(f"Critical Error initializing AI resources: {e}")

    def get_db_connection(self):
        return pymysql.connect(**DB_CONFIG)

    def _execute_safe_sql(self, query):
        """Execute a read-only SQL query safely."""
        # Basic safety: ensure it's a SELECT
        if not re.match(r'^\s*SELECT', query, re.IGNORECASE):
            return "Error: I can only execute read-only (SELECT) queries."
            
        conn = self.get_db_connection()
        if not conn: return "Database connection failed."
        
        try:
            with conn.cursor(pymysql.cursors.DictCursor) as cursor: # Use DictCursor for readability
                cursor.execute(query)
                result = cursor.fetchall()
                if not result:
                    return "No data found matching your query."
                return str(result) # Convert list of dicts to string context
        except Exception as e:
            return f"SQL Error: {e}"
        finally:
            conn.close()

    def determine_intent_and_solve(self, message):
        """
        Hybrid logic:
        1. If it asks for counts/stats ("how many", "count"), use SQL generation.
        2. If it asks for specific student info ("who is", "details"), use Vector Search.
        3. Else, general chat.
        """
        message_lower = message.lower()
        
        # --- PATH 1: SQL / STATISTICS ---
        if any(w in message_lower for w in ['how many', 'count', 'total', 'stats', 'number of']):
            return self._handle_sql_query(message)
            
        # --- PATH 2: VECTOR SEARCH / SPECIFIC INFO ---
        if self.vector_store and any(w in message_lower for w in ['who is', 'details', 'tell me about', 'student']):
            return self._handle_vector_query(message)
            
        # --- PATH 3: GENERAL CHAT (Direct LLM) ---
        return self.llm.invoke(message).content if self.llm else "AI not ready."

    def _handle_sql_query(self, message):
        """Generate and execute SQL for statistical questions."""
        
        db_schema = """
        Table: studentdata
        Columns: 
          - `Student Cvue No.` (Primary Identifier)
          - `Student Name`
          - Batch (e.g., '2024', '2025')
          - `RC Name` (Residential College)
          - Gender
          - HomeTown
        
        Table: NightoutLogs
        Columns: 
          - `CVUE Student Number`
          - `Student Name`
          - `IN-OUT` (values: 'IN', 'OUT')
          - `Last Punch Date` (DateTime)
        """
        
        prompt = f"""
        You are a SQL Expert for a Student Tracking System.
        Schema: {db_schema}
        
        User Question: "{message}"
        
        Instructions:
        1. Write a valid MySQL SELECT query to answer the question.
        2. Return ONLY the SQL query. No explanation, no markdown (no ```sql).
        3. Do not use any non-SELECT commands.
        """
        
        try:
            generated_sql = self.llm.invoke(prompt).content.strip().replace('```sql', '').replace('```', '')
            print(f"Generated SQL: {generated_sql}")
            
            # Execute
            result_str = self._execute_safe_sql(generated_sql)
            
            # Synthesize answer
            final_prompt = f"""
            User asked: {message}
            
            Database Query Result:
            {result_str}
            
            Task: Provide a natural language answer to the user based on the result.
            """
            return self.llm.invoke(final_prompt).content
            
        except Exception as e:
            return f"I tried to query the database but failed: {e}"

    def _handle_vector_query(self, message):
        """Retrieve context from Vector DB and answer."""
        retriever = self.vector_store.as_retriever(search_kwargs={"k": 3})
        docs = retriever.invoke(message)
        context = "\n\n".join([d.page_content for d in docs])
        
        if not context:
            return "I couldn't find any relevant student records for that inquiry."

        prompt = f"""
        Context from Student Database:
        {context}
        
        User Query: {message}
        
        Assistant: Based on the database records above, here is the answer:
        """
        return self.llm.invoke(prompt).content

sts_ai = STChatbotAI()

@app.route('/health', methods=['GET'])
def health_check():
    return jsonify({"status": "healthy", "service": "FLAME STS OpenRouter AI"})

@app.route('/chat', methods=['POST'])
def chat():
    data = request.get_json()
    message = data.get('message', '')
    if not message: return jsonify({"error": "Message required"}), 400
    
    response = sts_ai.determine_intent_and_solve(message)
    return jsonify({"message": response})

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5001, debug=True)