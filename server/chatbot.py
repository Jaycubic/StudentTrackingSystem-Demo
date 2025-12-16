"""
FLAME University STS Chatbot powered by OpenRouter (NVIDIA Nemotron-3-Nano-30B-A3B:free)
Hybrid architecture: Primary REST API calls to Node.js backend for structured queries,
with vector search fallback via ChromaDB for fuzzy/unknown queries.
Uses iterative function-calling (max 5 iterations).
"""
import os
import requests
import json
from flask import Flask, request, jsonify
from openai import OpenAI
from langchain_chroma import Chroma
from langchain_huggingface import HuggingFaceEmbeddings
from datetime import datetime, timedelta
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

app = Flask(__name__)

# --- Configuration ---
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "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")
MODEL_NAME = "meta-llama/llama-3.3-70b-instruct:free"
BASE_URL = "http://localhost:3000/api/students"
VECTOR_DB_DIR = "./vector_db"
EMBEDDING_MODEL_NAME = "all-MiniLM-L6-v2"
CACHE_TTL = 60  # seconds

# Initialize OpenRouter Client (OpenAI-compatible)
client = OpenAI(
    api_key=OPENROUTER_API_KEY,
    base_url="https://openrouter.ai/api/v1"
)

# Initialize Vector Store (Lazy load)
vector_store = None
try:
    embeddings = HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL_NAME)
    vector_store = Chroma(
        persist_directory=VECTOR_DB_DIR,
        embedding_function=embeddings
    )
    print("[Info] Vector Store initialized.")
except Exception as e:
    print(f"[Warning] Vector Store init: {e}")

# In-memory session storage
chat_sessions = {}

# Simple response cache (TTL: 60 seconds)
response_cache = {}

# System Prompt
SYSTEM_PROMPT = """
You are the FLAME University Student Tracking System (STS) Assistant.
You support staff by analyzing student data, tracking night outs, and providing statistics.
Available Tools:
1. get_student_stats(batch, rc, gender): Count students with filtering via REST API.
2. get_student_details(cvue): Get full profile by CVUE number via REST API.
3. get_nightout_logs(cvue): Get recent IN/OUT logs via REST API.
4. search_vector_db(query): Fallback search for qualitative info (names, descriptions) if no exact match or name-based query without CVUE.
Guidelines:
- Prefer REST API tools first for structured queries (e.g., stats, details by ID, logs).
- Use vector search only if 'no exact match' or for fuzzy name searches without CVUE.
- Be professional and concise. Use current data.
- If asking for "how many", use get_student_stats.
- If asking for "details" or "who is" with CVUE, use get_student_details.
- If asking for "who is [Name]" without CVUE, use search_vector_db to find CVUE first.
"""

# --- Utility Functions ---
def get_or_create_session(session_id: str):
    """Get existing session or create new one."""
    if session_id not in chat_sessions:
        chat_sessions[session_id] = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "assistant", "content": "Ready to help with STS data."}
        ]
        print(f"[Session] Created new session: {session_id}")
    return chat_sessions[session_id]

def call_sts_api(endpoint: str, params: dict = None):
    """Execute HTTP request to STS Node.js backend with caching and error handling."""
    cache_key = f"{endpoint}:{json.dumps(params, sort_keys=True) if params else ''}"
    # Check cache
    if cache_key in response_cache:
        cached_data, timestamp = response_cache[cache_key]
        if (datetime.now() - timestamp).total_seconds() < CACHE_TTL:
            print(f"[Cache Hit] {endpoint}")
            return cached_data
    try:
        url = BASE_URL + endpoint
        print(f"[API Call] {url} with params: {params}")
        headers = {
            'X-Internal-Service': 'chatbot',
            'Content-Type': 'application/json'
        }
        response = requests.get(url, params=params, headers=headers, timeout=5)
        response.raise_for_status()
        data = response.json()
        print(f"[API Response] Success: {len(str(data))} bytes")
        # Store in cache
        response_cache[cache_key] = (data, datetime.now())
        return data
    except requests.exceptions.Timeout:
        error_msg = "STS API timeout. Please try again."
        print(f"[API Error] Timeout on {endpoint}")
        return {"error": error_msg}
    except requests.exceptions.ConnectionError:
        error_msg = "Cannot connect to STS API."
        print(f"[API Error] Connection failed to {endpoint}")
        return {"error": error_msg}
    except requests.exceptions.HTTPError as e:
        error_msg = f"STS API error: {e.response.status_code}"
        print(f"[API Error] HTTP {e.response.status_code} on {endpoint}")
        return {"error": error_msg}
    except Exception as e:
        error_msg = f"Unexpected API error: {str(e)}"
        print(f"[Error] {error_msg}")
        return {"error": error_msg}

def validate_date_param(date_str):
    """Validate date format YYYY-MM-DD."""
    try:
        datetime.strptime(date_str, '%Y-%m-%d')
        return True
    except ValueError:
        return False

# --- Tool Implementations ---
def get_student_stats(batch: str = None, rc: str = None, gender: str = None):
    """Get count of students filtered by batch, RC, or gender."""
    params = {}
    if batch and batch.lower() != 'all':
        params['batch'] = batch
    if rc and rc.lower() != 'all':
        params['rc'] = rc
    if gender and gender.lower() != 'all':
        params['gender'] = gender
    return call_sts_api("/total-count", params)  # Adapt to existing endpoint; assume filters supported

def get_student_details(cvue: str):
    """Get full details of a student by CVUE number."""
    if not cvue:
        return {"error": "CVUE required"}
    # Assuming endpoint is GET /:id
    return call_sts_api(f"/{cvue}", {})

def get_nightout_logs(cvue: str):
    """Get recent night out logs for a student."""
    if not cvue:
        return {"error": "CVUE required"}
    # Assuming endpoint like /:cvue/tracking-info or adapt
    return call_sts_api(f"/{cvue}/tracking-info", {})

def search_vector_db(query: str):
    """Search for students by name or description using vector store."""
    if not vector_store:
        return {"error": "Vector store not initialized"}
    if not query:
        return {"error": "Query required"}
    try:
        results = vector_store.similarity_search(query, k=3)
        return [{"content": d.page_content, "metadata": d.metadata} for d in results]
    except Exception as e:
        print(f"[Vector Error] {e}")
        return {"error": str(e)}

# --- OpenAI-Compatible Tool Definitions ---
def create_tools():
    """Create tools for function calling (OpenAI format)."""
    return [
        {
            "type": "function",
            "function": {
                "name": "get_student_stats",
                "description": "Get counts of students filtered by batch, RC, or gender.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "batch": {"type": "string", "description": "Batch year or 'all'"},
                        "rc": {"type": "string", "description": "Residential College name or 'all'"},
                        "gender": {"type": "string", "description": "Gender (Male/Female) or 'all'"}
                    }
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "get_student_details",
                "description": "Get detailed profile of a student by their CVUE ID number.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "cvue": {"type": "string", "description": "Student CVUE Number (ID)"}
                    },
                    "required": ["cvue"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "get_nightout_logs",
                "description": "Get recent IN/OUT punch logs for a student.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "cvue": {"type": "string", "description": "Student CVUE Number (ID)"}
                    },
                    "required": ["cvue"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "search_vector_db",
                "description": "Fallback: Search for a student by name or general query when ID is unknown or no exact match.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {"type": "string", "description": "Search query like 'Student named John' or 'Batch 2024'"}
                    },
                    "required": ["query"]
                }
            }
        }
    ]

# --- Chat Logic ---
def execute_function_call(function_name: str, function_args: dict):
    """Execute a function call and return JSON result."""
    print(f"[Function Call] {function_name} with args: {function_args}")
    try:
        # Clean args, validate dates if any
        args = {k: v for k, v in function_args.items() if v is not None}
        for date_key in ['date', 'startDate', 'endDate']:
            if date_key in args and not validate_date_param(args[date_key]):
                return {"error": f"Invalid date format for {date_key}. Use YYYY-MM-DD."}

        if function_name == "get_student_stats":
            return get_student_stats(**args)
        elif function_name == "get_student_details":
            return get_student_details(args.get('cvue'))
        elif function_name == "get_nightout_logs":
            return get_nightout_logs(args.get('cvue'))
        elif function_name == "search_vector_db":
            return search_vector_db(args.get('query'))
        else:
            return {"error": f"Unknown function: {function_name}"}
    except Exception as e:
        error_msg = f"Error in {function_name}: {str(e)}"
        print(f"[Error] {error_msg}")
        return {"error": error_msg}

def process_chat(session_id, user_message):
    """Main chat loop with iterative function calling (max 5 turns)."""
    if not user_message.strip():
        return "Please provide a message."
    if len(user_message) > 2000:
        return "Message too long. Please shorten it."

    print(f"\n[Chat] Session: {session_id}, User: {user_message}")
    history = get_or_create_session(session_id)
    history.append({"role": "user", "content": user_message})

    tools = create_tools()

    max_iterations = 5
    for iteration in range(max_iterations):
        print(f"[Iteration {iteration + 1}] Calling OpenRouter...")
        try:
            response = client.chat.completions.create(
                model=MODEL_NAME,
                messages=history,
                tools=tools,
                tool_choice="auto",
                temperature=0.4,
                stream=False
            )
            if not response.choices or not response.choices[0].message.content:
                return "No response from AI."

            message = response.choices[0].message
            if message.tool_calls:
                # Handle tool calls
                for tool_call in message.tool_calls:
                    fn_name = tool_call.function.name
                    fn_args = json.loads(tool_call.function.arguments)
                    result = execute_function_call(fn_name, fn_args)

                    # Append assistant message with tool call
                    history.append({
                        "role": "assistant",
                        "content": None,
                        "tool_calls": [tool_call.model_dump(exclude_none=True)]
                    })

                    # Append tool response
                    history.append({
                        "role": "tool",
                        "tool_call_id": tool_call.id,
                        "name": fn_name,
                        "content": json.dumps(result)
                    })
                print(f"[Function Result] Processed {len(message.tool_calls)} tool calls")
            else:
                # Final text response
                final_text = message.content or "Processed."
                history.append({"role": "assistant", "content": final_text})
                print(f"[Response] {final_text[:100]}...")
                return final_text
        except Exception as e:
            error_type = type(e).__name__
            print(f"[Error] OpenRouter call ({error_type}): {str(e)}")
            if "quota" in str(e).lower() or "rate limit" in str(e).lower():
                return "High demand. Try again soon."
            elif "timeout" in str(e).lower():
                return "AI processing timeout. Simplify your query."
            else:
                return f"Unexpected error: {error_type}. Please rephrase."
    return "Query too complex. Try simplifying."

# --- API Endpoints ---
@app.route('/chat', methods=['POST'])
def chat_endpoint():
    data = request.get_json()
    if not data:
        return jsonify({"error": "No JSON data"}), 400
    message = data.get('message', '').strip()
    session_id = data.get('session_id', 'default')
    response_text = process_chat(session_id, message)
    return jsonify({"response": response_text, "session_id": session_id})

@app.route('/chat/new', methods=['POST'])
def new_chat():
    data = request.get_json()
    if not data or 'session_id' not in data:
        return jsonify({"error": "Missing session_id"}), 400
    session_id = data['session_id'].strip()
    if not session_id:
        return jsonify({"error": "Invalid session_id"}), 400
    get_or_create_session(session_id)  # Resets by overwriting
    return jsonify({"success": True, "message": "New session created", "session_id": session_id})

@app.route('/chat/sessions', methods=['GET'])
def list_sessions():
    return jsonify({"sessions": list(chat_sessions.keys()), "count": len(chat_sessions)})

@app.route('/health', methods=['GET'])
def health():
    return jsonify({
        "status": "healthy",
        "service": "FLAME STS Chatbot AI (OpenRouter)",
        "active_sessions": len(chat_sessions)
    })

if __name__ == '__main__':
    print("Starting FLAME STS Chatbot Server...")
    app.run(host='127.0.0.1', port=5001, debug=False)