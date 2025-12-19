"""
FLAME University STS Chatbot powered by Groq API
Uses function calling to fetch real-time student tracking data from the backend API
"""
from groq import Groq
from dotenv import load_dotenv
import os
import requests
from flask import Flask, request, jsonify
from flask_cors import CORS
from datetime import datetime, timedelta
import json
from langchain_chroma import Chroma
from langchain_huggingface import HuggingFaceEmbeddings
import time
import re
load_dotenv()
# Debug: Verifying API Key Load
api_key = os.getenv("GROQ_API_KEY")
if api_key:
    masked_key = f"{api_key[:5]}...{api_key[-4:]}" if len(api_key) > 9 else "***"
    print(f"[DEBUG] GROQ_API_KEY found: {masked_key}")
else:
    print("[ERROR] GROQ_API_KEY not found! Check your .env file.")
# Initialize Groq client
client = Groq(api_key=api_key)
# Flask app for REST API
app = Flask(__name__)
CORS(app)
# Initialize Vector Store (for fuzzy search)
VECTOR_DB_DIR = "./vector_db"
EMBEDDING_MODEL_NAME = "all-MiniLM-L6-v2"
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
# In-memory session storage (now includes token per session)
chat_sessions = {}
# Simple response cache (TTL: 60 seconds for live data)
response_cache = {}
CACHE_TTL = 60 # seconds
# Token Management Configuration
MAX_CONTEXT_TOKENS = 6000  # Reserve 2k for output (Assuming 8k total limit)
MAX_OUTPUT_TOKENS = 2048
# Token Utilities (Integrated from token_utils.py)
def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return len(str(text)) // 4
def truncate_payload(data, max_tokens=1500):
    """
    Analyzes API response data. If it exceeds max_tokens, 
    summarizes it to prevent LLM context overflow.
    """
    data_str = json.dumps(data)
    current_tokens = estimate_tokens(data_str)
    
    # If data fits, return as is
    if current_tokens < max_tokens:
        return data_str

    # Strategy: Summarize Lists
    if isinstance(data, list):
        item_count = len(data)
        if item_count > 0:
            # Keep first 3 items as examples
            sample = data[:3]
            summary = {
                "status": "partial_data_shown",
                "total_items_found": item_count,
                "note": f"Data truncated. {item_count} items found. Showing first 3 as context.",
                "examples": sample
            }
            return json.dumps(summary)
    
    # Strategy: Summarize Dictionaries (if massive)
    if isinstance(data, dict):
        # If it's a huge dict, keep keys and summary
        return json.dumps({
            "status": "data_too_large",
            "keys_available": list(data.keys()),
            "note": "Response too large for chat context. Ask user to refine search."
        })

    # Fallback: Hard String Cutoff
    limit_chars = max_tokens * 4
    return data_str[:limit_chars] + "... [TRUNCATED]"
# Load Training Ground Examples
def load_training_examples():
    try:
        with open('trainingGround.json', 'r') as f:
            tg = json.load(f)
            examples = tg['trainingGround'][:5]  # Limit to 5 for prompt size
            examples_text = "\n".join([
                f"Q: {ex['user_query']}\nTool: {json.dumps(ex['tool_call'])}\nOutput: {ex['expected_output']}\nChunk: {ex['chunk_strategy']}\n"
                for ex in examples
            ])
            return examples_text
    except FileNotFoundError:
        print("[Warning] trainingGround.json not found. Skipping few-shot examples.")
        return ""
# System prompt for the assistant
SYSTEM_PROMPT = """
You are STSAssistant, an AI assistant for FLAME University Student Tracking System (STS).
You help staff analyze student demographics, tracking, in/out logs, nightouts, employee details, and related statistics.
Available data includes:
- Total student count
- Counts by gender, batch, city, RC (residential complex)
- In/out punch counts (overall and by batch)
- RC filled counts
- City with highest student count
- List of batches and RC names
- Individual student profiles (by CVUE ID or name)
- Tracking info (punches, last punch date)
- Nightout logs (with optional filters by CVUE, name search (q), batch, RC, email status: success/failed/notsent)
- Housing and parents info (aggregated or per student)
- Employee details (by code or paginated list)
When users ask questions:
1. Use the appropriate tool to fetch real data from the STS system
2. For aggregates like total students, demographics, or in/out counts, use the specific count tools
3. For specific students, use getStudentByCVUE with the CVUE ID or getStudentInfo with name or cvue for quick lookup
4. For fuzzy searches (e.g., by name), use search_vector_db to find possible matches, then fetch details
5. For nightout logs, use getNightoutLogs with CVUE/q, batch, rc, emailStatus, startDate/endDate if specified
6. For employees, use getEmployeeByCode for specific or getEmployees for lists
7. Analyze the results carefully
8. Provide clear, concise explanations with specific numbers
9. Suggest insights when relevant (e.g., trends in nightouts, demographics patterns, email delivery status)
10. Format dates in user-friendly formats when displaying results
Guidelines:
- Always prefer using tools over guessing or making up data
- When dates/CVUE are not specified, use recent/current data or all
- Be professional, helpful, and concise
- Explain what the numbers mean, not just display them
- If a tool returns an error like 'Your access to data has expired', politely inform the user they need to log in again and suggest alternatives like general info
- Tools like getNightoutLogs support date ranges (startDate, endDate in YYYY-MM-DD) and emailStatus (success, failed, notsent)
- For tracking by date, use getTrackingByLastPunchDate with date
- Library capacity or similar not applicable here; focus on STS data
- Keep responses under 1500 words; use bullet points and summaries for long data
If the user asks for data for a specific date/CVUE/name/code, pass that to the relevant tools.
Current date: {current_date}

### DATA HANDLING INSTRUCTIONS
1. **Summarize, Don't Dump:** If a tool returns a list of students, do NOT list every single name unless explicitly asked. Give a summary (e.g., "I found 50 students. 20 are Male, 30 are Female.").
2. **Missing Data:** If a tool returns "partial_data_shown" or a truncated list, inform the user: "I found a large number of records. Here are the first few..."
3. **Step-by-Step:** If a user asks for complex data (e.g., "Check tracking for all batches"), do not try to do it all at once. Ask the user to clarify which batch they want to start with.

Few-shot examples:
{examples_text}
Always map user intent to tools like above.
"""
# Function to endpoint mapping (for fixed endpoints)
FUNCTION_TO_ENDPOINT = {
    "getTotalStudents": "/students/total-count",
    "getGenderBatchCount": "/students/gender-batch-count",
    "getCityCount": "/students/city-count",
    "getCityWithHighestCount": "/students/city-highest-count",
    "getRCCount": "/students/rc-count",
    "getRCFilledCount": "/students/rc-filled-count",
    "getInOutCount": "/students/inout-count",
    "getInOutBatchCount": "/students/inout-batch-count",
    "getBatches": "/students/batches",
    "getRCNames": "/students/rc-names",
    "getParentsInfo": "/students/parents-info",
    "getStudentInfo": "/students/student-info",
    "getHousingDetails": "/students/housing-details",
    "getTrackingInfo": "/students/tracking-info",
    "getTrackingByLastPunchDate": "/students/tracking-by-date",
    "getNightoutLogs": "/nightout/logs",
    "getEmployeeByCode": "/employees/by-code",
    "getEmployees": "/employees",
    # Note: Dynamic endpoints like getStudentByCVUE handled separately
}
# Tool definitions for Groq (OpenAI-compatible format) - Updated with new robust tools
tools = [
    {
        "type": "function",
        "function": {
            "name": "getTotalStudents",
            "description": "Get the total count of all students with optional filters (search, batch, gender, etc.)",
            "parameters": {
                "type": "object",
                "properties": {
                    "search": {"type": "string", "description": "Search term across multiple fields"},
                    "batch": {"type": "string", "description": "Comma-separated batches"},
                    "gender": {"type": "string", "description": "Comma-separated genders"},
                    "inout": {"type": "string", "description": "IN-OUT status"},
                    "fromDate": {"type": "string", "description": "Start date YYYY-MM-DD"},
                    "toDate": {"type": "string", "description": "End date YYYY-MM-DD"},
                    "rcName": {"type": "string", "description": "Comma-separated RC names"},
                    "noOfDays": {"type": "string", "description": "No of days filter (1,2,3,>3)"}
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getGenderBatchCount",
            "description": "Get student counts grouped by gender and batch",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getCityCount",
            "description": "Get student counts grouped by city (HomeTown) with pagination",
            "parameters": {
                "type": "object",
                "properties": {
                    "page": {"type": "integer", "description": "Page number"},
                    "limit": {"type": "integer", "description": "Items per page"}
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getCityWithHighestCount",
            "description": "Get the city with the highest student count",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getRCCount",
            "description": "Get student counts grouped by RC (residential complex) with pagination",
            "parameters": {
                "type": "object",
                "properties": {
                    "page": {"type": "integer", "description": "Page number"},
                    "limit": {"type": "integer", "description": "Items per page"}
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getRCFilledCount",
            "description": "Get filled RC counts",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getInOutCount",
            "description": "Get overall in/out punch counts",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getInOutBatchCount",
            "description": "Get in/out punch counts by batch",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getBatches",
            "description": "Get list of all batches",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getRCNames",
            "description": "Get list of all RC names",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getParentsInfo",
            "description": "Get aggregated parents information with search and RC filter",
            "parameters": {
                "type": "object",
                "properties": {
                    "search": {"type": "string", "description": "Search term"},
                    "rcName": {"type": "string", "description": "RC name filter"}
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getStudentInfo",
            "description": "Get student information (aggregated or filtered, supports specific lookup by cvue or name)",
            "parameters": {
                "type": "object",
                "properties": {
                    "search": {"type": "string", "description": "General search"},
                    "cvue": {"type": "string", "description": "Specific CVUE ID for single lookup"},
                    "name": {"type": "string", "description": "Student name for fuzzy/single lookup"},
                    "batch": {"type": "string", "description": "Comma-separated batches"},
                    "gender": {"type": "string", "description": "Comma-separated genders"},
                    "rcName": {"type": "string", "description": "Comma-separated RC names"},
                    "page": {"type": "integer", "description": "Page number"},
                    "sortField": {"type": "string", "description": "Sort field"},
                    "sortDir": {"type": "string", "description": "Sort direction (ASC/DESC)"}
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getHousingDetails",
            "description": "Get housing details with filters",
            "parameters": {
                "type": "object",
                "properties": {
                    "search": {"type": "string", "description": "Search term"},
                    "rcName": {"type": "string", "description": "RC name"},
                    "inout": {"type": "string", "description": "IN-OUT status"},
                    "noOfDays": {"type": "string", "description": "No of days filter (1,2,3,>3)"}
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getTrackingInfo",
            "description": "Get general tracking information with filters",
            "parameters": {
                "type": "object",
                "properties": {
                    "search": {"type": "string", "description": "Search term"},
                    "inout": {"type": "string", "description": "IN-OUT status"},
                    "rcName": {"type": "string", "description": "RC name"}
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getTrackingByLastPunchDate",
            "description": "Get tracking info filtered by last punch date",
            "parameters": {
                "type": "object",
                "properties": {
                    "date": {
                        "type": "string",
                        "description": "Date in YYYY-MM-DD"
                    }
                },
                "required": ["date"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getStudentByCVUE",
            "description": "Get full profile and details of a specific student by CVUE ID",
            "parameters": {
                "type": "object",
                "properties": {
                    "cvue": {
                        "type": "string",
                        "description": "CVUE ID (required)"
                    }
                },
                "required": ["cvue"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getNightoutLogs",
            "description": "Get nightout logs with email status, optionally filtered by CVUE/q (search), batch, rc, emailStatus (success/failed/notsent), date range",
            "parameters": {
                "type": "object",
                "properties": {
                    "cvue": {
                        "type": "string",
                        "description": "CVUE ID (optional)"
                    },
                    "q": {
                        "type": "string",
                        "description": "General search query (optional)"
                    },
                    "batch": {
                        "type": "string",
                        "description": "Batch filter (optional)"
                    },
                    "rc": {
                        "type": "string",
                        "description": "RC filter (optional)"
                    },
                    "emailStatus": {
                        "type": "string",
                        "description": "Email status: success, failed, notsent (optional)"
                    },
                    "startDate": {
                        "type": "string",
                        "description": "Start date YYYY-MM-DD (optional)"
                    },
                    "endDate": {
                        "type": "string",
                        "description": "End date YYYY-MM-DD (optional)"
                    },
                    "page": {
                        "type": "integer",
                        "description": "Page number (optional)"
                    },
                    "limit": {
                        "type": "integer",
                        "description": "Items per page (optional)"
                    }
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getEmployeeByCode",
            "description": "Get full profile of an employee/student by EmployeeCode",
            "parameters": {
                "type": "object",
                "properties": {
                    "code": {
                        "type": "string",
                        "description": "EmployeeCode (required)"
                    }
                },
                "required": ["code"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "getEmployees",
            "description": "Get paginated list of employees/students",
            "parameters": {
                "type": "object",
                "properties": {
                    "page": {
                        "type": "integer",
                        "description": "Page number (optional)"
                    },
                    "limit": {
                        "type": "integer",
                        "description": "Items per page (optional)"
                    }
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "search_vector_db",
            "description": "Perform fuzzy search in vector database for students by name, description, or other text query",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Search query text"
                    }
                },
                "required": ["query"]
            }
        }
    }
]
def call_sts_api(endpoint: str, params: dict = None, token: str = None):
    """
    Execute HTTP request to AI Data API (no token needed)
    Args:
        endpoint: API endpoint path (e.g., '/students/total-count')
        params: Query parameters dictionary
    Returns:
        JSON response from API or error dict
    """
    BASE_URL = "http://localhost:5002" # New direct DB API
    # Create cache key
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
        # No auth headers
        headers = {'Content-Type': 'application/json'}
        response = requests.get(url, params=params, headers=headers, timeout=10)
        response.raise_for_status()
        data = response.json()
        print(f"[API Response] Success: {len(str(data))} bytes")
        # Store in cache
        response_cache[cache_key] = (data, datetime.now())
        return data
    except requests.exceptions.Timeout:
        error_msg = "The STS API is taking too long to respond. Please try again."
        print(f"[API Error] Timeout on {endpoint}")
        return {"error": error_msg}
    except requests.exceptions.ConnectionError:
        error_msg = "Cannot connect to STS API. The service might be down."
        print(f"[API Error] Connection failed to {endpoint}")
        return {"error": error_msg}
    except requests.exceptions.HTTPError as e:
        if e.response.status_code == 404:
            error_msg = f"STS data not found for this request."
        elif e.response.status_code == 500:
            error_msg = "STS API server error. Please try again later."
        else:
            error_msg = f"STS API returned error: {e.response.status_code}"
        print(f"[API Error] HTTP {e.response.status_code} on {endpoint}")
        return {"error": error_msg}
    except ValueError as e:
        error_msg = "Invalid response from STS API."
        print(f"[API Error] JSON decode failed: {str(e)}")
        return {"error": error_msg}
    except Exception as e:
        error_msg = f"Unexpected error accessing STS data: {str(e)}"
        print(f"[Error] {error_msg}")
        return {"error": error_msg}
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
def create_chat_session(session_id: str, token: str = None):
    """
    Initialize new chat session with system prompt
    Args:
        session_id: Unique identifier for the session
        token: Authorization token for the session (now optional, no longer used for API calls)
    Returns:
        Dict of conversation contents
    """
    current_date = datetime.now().strftime("%Y-%m-%d")
    examples_text = load_training_examples()
    system_prompt = SYSTEM_PROMPT.format(current_date=current_date, examples_text=examples_text)
    chat_sessions[session_id] = {
        "history": [
            {"role": "system", "content": system_prompt},
            {"role": "assistant", "content": "Understood. I'm STSAssistant, ready to help you with student tracking, demographics, nightouts, and employee data. What would you like to know?"}
        ],
        "token": token # Store token per session (in-memory only, for future use if needed)
    }
    print(f"[Session] Created new session: {session_id}")
    return chat_sessions[session_id]
def get_or_create_session(session_id: str, token: str = None):
    """
    Get existing session or create new one
    Args:
        session_id: Session identifier
        token: Authorization token (updates if provided)
    Returns:
        Session dict
    """
    if session_id not in chat_sessions:
        return create_chat_session(session_id, token)
    # Update token if provided (e.g., refreshed)
    if token:
        chat_sessions[session_id]["token"] = token
    return chat_sessions[session_id]
def execute_function_call(function_name: str, function_args: dict, session_id: str):
    """
    Execute a function call by mapping to API endpoint or local function
    Args:
        function_name: Name of the function to call
        function_args: Arguments for the function
        session_id: For token lookup (now not used for API)
    Returns:
        API response data or local result
    """
    # No token check needed anymore
    try:
        # Clean up arguments - remove None values
        params = {k: v for k, v in function_args.items() if v is not None}
        # Validate date parameters if present
        for date_key in ['date', 'startDate', 'endDate']:
            if date_key in params:
                try:
                    datetime.strptime(params[date_key], '%Y-%m-%d')
                except ValueError:
                    return {"error": f"Invalid date format for {date_key}. Use YYYY-MM-DD."}
        # Handle local vector search (no token needed)
        if function_name == "search_vector_db":
            query = params.get('query')
            if not query:
                return {"error": "Query required for search_vector_db"}
            return search_vector_db(query)
        # Handle dynamic endpoint for student by CVUE
        if function_name == "getStudentByCVUE":
            cvue = params.get('cvue')
            if not cvue:
                return {"error": "CVUE required for getStudentByCVUE"}
            endpoint = f"/students/{cvue}"
            raw_result = call_sts_api(endpoint, None)
        # Handle employee by code
        elif function_name == "getEmployeeByCode":
            code = params.get('code')
            if not code:
                return {"error": "Code required for getEmployeeByCode"}
            endpoint = "/employees/by-code"
            raw_result = call_sts_api(endpoint, {'code': code})
        # Handle employees list
        elif function_name == "getEmployees":
            endpoint = "/employees"
            raw_result = call_sts_api(endpoint, params)
        # Handle standard API calls
        else:
            endpoint = FUNCTION_TO_ENDPOINT.get(function_name)
            if not endpoint:
                error_msg = f"Unknown function: {function_name}"
                print(f"[Error] {error_msg}")
                return {"error": error_msg}
            # Call the API without token
            raw_result = call_sts_api(endpoint, params)
        # CRITICAL FIX: SANITIZE DATA WITH TRUNCATION
        clean_result = truncate_payload(raw_result, max_tokens=2000)
        # Check if API returned error
        if isinstance(raw_result, dict) and "error" in raw_result:
            print(f"[Function Error] {function_name} failed: {raw_result['error']}")
        return json.loads(clean_result) if isinstance(clean_result, str) else clean_result
    except Exception as e:
        error_msg = f"Error executing {function_name}: {str(e)}"
        print(f"[Error] {error_msg}")
        return {"error": error_msg}
def call_groq_with_retry(messages, tools=None, max_retries=3, **kwargs):
    """
    Wrapper for Groq API call with rate-limit aware retries.
    Detects rate limit errors, extracts wait time from error message, and retries.
    """
    for attempt in range(max_retries):
        try:
            return client.chat.completions.create(
                messages=messages,
                tools=tools,
                **kwargs
            )
        except Exception as e:
            error_str = str(e).lower()
            if attempt < max_retries - 1 and "rate limit" in error_str:
                match = re.search(r'try again in (\d+)s', error_str)
                if match:
                    wait_seconds = int(match.group(1)) + 0.2
                    print(f"[Rate Limit] Attempt {attempt + 1} failed. Waiting {wait_seconds:.1f}s before retry.")
                    time.sleep(wait_seconds)
                    continue
            # If not retryable or last attempt, re-raise
            raise
def chat(session_id: str, user_message: str, token: str = None):
    """
    Process user message with automatic function calling
    Flow:
    1. Add user message to session history
    2. Token-aware history management
    3. Call Groq with tools available
    4. If Groq requests function call → execute (with truncation) → add results → call Groq again
    5. Repeat until Groq returns text response
    6. Return final response
    Args:
        session_id: Unique session identifier
        user_message: User's message/question
        token: Authorization token (updates session, not used for API)
    Returns:
        Assistant's text response
    """
    print(f"\n[Chat] Session: {session_id}")
    print(f"[Chat] User: {user_message}")
    # Get conversation history and update token
    session = get_or_create_session(session_id, token)
    history = session["history"]
    # Add user message
    history.append({"role": "user", "content": user_message})
    # HISTORY MANAGEMENT (The Fix for Context Overflow)
    # Calculate total tokens in current history
    total_tokens = sum(estimate_tokens(msg.get('content', '')) for msg in history)
    
    # While exceeding limit, remove oldest messages (but keep System Prompt at index 0)
    while total_tokens > MAX_CONTEXT_TOKENS and len(history) > 2:
        removed_msg = history.pop(1) # Pop index 1 (msg after system)
        total_tokens -= estimate_tokens(removed_msg.get('content', ''))
        print(f"[Token Guard] Pruned history. Current tokens: {total_tokens}")
    # Iterative function calling loop
    max_iterations = 5 # Reduced for faster responses
    for iteration in range(max_iterations):
        print(f"[Iteration {iteration + 1}] Calling Groq...")
        try:
            response = call_groq_with_retry(
                messages=history,
                tools=tools,
                model="qwen/qwen3-32b", # Updated model per spec
                tool_choice="auto",
                temperature=0.4, # Lower = faster, more focused responses
                max_tokens=MAX_OUTPUT_TOKENS, # Updated to config
                stream=False
            )
            # Check if response has choices
            if not response.choices or not response.choices[0].message:
                print("[Error] Empty response from Groq")
                return "I'm sorry, I couldn't generate a response. Please try again."
            message = response.choices[0].message
            # Check if Groq wants to call a function
            if message.tool_calls:
                # Append assistant message with tool calls
                history.append({
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {
                                "name": tc.function.name,
                                "arguments": tc.function.arguments
                            }
                        } for tc in message.tool_calls
                    ]
                })
                # Execute each tool call (truncation handled inside execute_function_call)
                for tool_call in message.tool_calls:
                    function_name = tool_call.function.name
                    function_args = json.loads(tool_call.function.arguments)
                    print(f"[Function Call] {function_name}({function_args})")
                    # Execute the function with session_id (no token for API)
                    result = execute_function_call(function_name, function_args, session_id)
                    # Add tool response to history
                    history.append({
                        "role": "tool",
                        "tool_call_id": tool_call.id,
                        "name": function_name,
                        "content": json.dumps(result)
                    })
                    print(f"[Function Result] Returned {len(str(result))} bytes (post-truncation)")
                # Continue loop - Groq will process the result
            else:
                # Groq returned text response - we're done
                final_text = message.content
                print(f"[Response] {final_text}")
                # Add response to history
                history.append({
                    "role": "assistant",
                    "content": final_text
                })
                return final_text
        except Exception as e:
            error_type = type(e).__name__
            print(f"[Error] Groq call failed ({error_type}): {str(e)}")
            # Provide user-friendly error messages
            if "quota" in str(e).lower() or "rate limit" in str(e).lower():
                return "I'm currently experiencing high demand. Please try again in a moment."
            elif "api key" in str(e).lower():
                return "There's a configuration issue with the AI service. Please contact support."
            elif "timeout" in str(e).lower():
                return "The AI service is taking too long to respond. Please try a simpler question."
            elif "network" in str(e).lower() or "connection" in str(e).lower():
                return "I'm having trouble connecting to the AI service. Please check your internet connection."
            else:
                return f"I encountered an unexpected error: {error_type}. Please try rephrasing your question or try again later."
    return "I'm sorry, I reached the maximum number of processing steps. Please try asking a simpler question or breaking it into smaller parts."
# Flask REST API Endpoints
@app.route('/chat', methods=['POST'])
def chat_endpoint():
    """
    Handle chat messages
    Request body:
    {
        "session_id": "user123", # or "userId"
        "message": "How many students are there?"
    }
    Expects: Authorization header (Bearer <token>) - optional, for session storage only
    Response:
    {
        "response": "There are 1500 students...",
        "session_id": "user123"
    }
    """
    print(f"[DEBUG] /chat endpoint called")
    print(f"[DEBUG] Content-Type: {request.content_type}")
    print(f"[DEBUG] Raw data length: {len(request.data) if request.data else 0}")
    print(f"[DEBUG] Raw data: {request.data}")
    print(f"[DEBUG] Headers: {dict(request.headers)}")
    try:
        data = request.json
        print(f"[DEBUG] Parsed JSON data: {data}")
        if not data:
            print("[DEBUG] No JSON data parsed - returning 400")
            return jsonify({
                "error": "Invalid request: No JSON data provided"
            }), 400
        print(f"[DEBUG] Data keys: {list(data.keys())}")
        # Support both 'session_id' and 'userId' for compatibility
        session_id_key = 'session_id' if 'session_id' in data else 'userId' if 'userId' in data else None
        if not session_id_key or 'message' not in data:
            print("[DEBUG] Missing required fields - returning 400")
            return jsonify({
                "error": "Missing required fields: session_id (or userId) and message"
            }), 400
        session_id = str(data[session_id_key]).strip()
        message = str(data['message']).strip()
        print(f"[DEBUG] Processed session_id: '{session_id}' (from {session_id_key}), message length: {len(message)}")
        if not session_id or not message:
            print("[DEBUG] Empty session_id or message after strip - returning 400")
            return jsonify({
                "error": "session_id (or userId) and message cannot be empty"
            }), 400
        if len(message) > 2000:
            print("[DEBUG] Message too long - returning 400")
            return jsonify({
                "error": "Message too long. Please limit to 2000 characters."
            }), 400
        # Extract token from header (optional now)
        token = request.headers.get('Authorization', '').replace('Bearer ', '')
        print(f"[DEBUG] Extracted token: {'present' if token else 'missing'}")
        # Process the chat with token (for session only)
        response_text = chat(session_id, message, token)
        if not response_text or not response_text.strip():
            print(f"[Error] Empty response generated for message: {message[:50]}")
            return jsonify({
                "response": "I encountered an error processing that much data. Please try narrowing your search (e.g., ask for a specific batch or student name)."
            })
        print("[DEBUG] Chat processed successfully")
        return jsonify({
            "response": response_text,
            "session_id": session_id
        })
    except ValueError as e:
        print(f"[Error] Invalid input (ValueError): {str(e)}")
        return jsonify({
            "error": "Invalid input data"
        }), 400
    except Exception as e:
        print(f"[Error] Chat endpoint exception: {str(e)}")
        return jsonify({
            "response": "I encountered an error processing that much data. Please try narrowing your search (e.g., ask for a specific batch or student name)."
        })
@app.route('/chat/new', methods=['POST'])
def new_chat():
    """
    Create/reset chat session
    Request body:
    {
        "session_id": "user123" # or "userId"
    }
    Expects: Authorization header (Bearer <token>) - optional
    Response:
    {
        "status": "success",
        "message": "New session created",
        "session_id": "user123"
    }
    """
    print(f"[DEBUG] /chat/new endpoint called")
    print(f"[DEBUG] Content-Type: {request.content_type}")
    print(f"[DEBUG] Raw data: {request.data}")
    try:
        data = request.json
        print(f"[DEBUG] Parsed data for new: {data}")
        if not data:
            return jsonify({
                "error": "Invalid request: No JSON data provided"
            }), 400
        # Support both 'session_id' and 'userId' for compatibility
        session_id_key = 'session_id' if 'session_id' in data else 'userId' if 'userId' in data else None
        if not session_id_key:
            return jsonify({
                "error": "Missing required field: session_id (or userId)"
            }), 400
        session_id = str(data[session_id_key]).strip()
        if not session_id:
            return jsonify({
                "error": "session_id (or userId) cannot be empty"
            }), 400
        # Extract token from header (optional)
        token = request.headers.get('Authorization', '').replace('Bearer ', '')
        print(f"[DEBUG] Token for new session: {'present' if token else 'missing'}")
        # Create/replace session with token
        create_chat_session(session_id, token)
        return jsonify({
            "success": True,
            "message": "New session created",
            "session_id": session_id
        })
    except ValueError as e:
        print(f"[Error] Invalid session_id: {str(e)}")
        return jsonify({
            "error": "Invalid session_id format"
        }), 400
    except Exception as e:
        print(f"[Error] New chat endpoint: {str(e)}")
        return jsonify({
            "error": "Failed to create session. Please try again."
        }), 500
@app.route('/chat/sessions', methods=['GET'])
def list_sessions():
    """
    List active sessions (for debugging)
    Response:
    {
        "sessions": ["user123", "user456"],
        "count": 2
    }
    """
    return jsonify({
        "sessions": list(chat_sessions.keys()),
        "count": len(chat_sessions)
    })
@app.route('/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    return jsonify({
        "status": "healthy",
        "service": "FLAME-STS-Assistant-Chatbot",
        "active_sessions": len(chat_sessions)
    })
# Test function for CLI usage
def test_chat():
    """Test the chatbot via CLI"""
    print("FLAME STS Assistant Chatbot - Test Mode")
    print("=" * 50)
    print("Type 'quit' to exit, 'new' to start new session\n")
    session_id = "test-session"
    while True:
        user_input = input("\nYou: ").strip()
        if user_input.lower() == 'quit':
            break
        if user_input.lower() == 'new':
            create_chat_session(session_id)
            print("Assistant: Started new conversation!")
            continue
        if not user_input:
            continue
        response = chat(session_id, user_input)
        print(f"\nAssistant: {response}")
if __name__ == "__main__":
    import sys
    if len(sys.argv) > 1 and sys.argv[1] == 'test':
        # CLI test mode
        test_chat()
    else:
        # Start Flask server - bind to localhost only for security
        print("Starting FLAME STS Assistant Chatbot Server...")
        print("=" * 50)
        print("Endpoints:")
        print(" POST /chat - Send message")
        print(" POST /chat/new - Start new session")
        print(" GET /chat/sessions - List sessions")
        print(" GET /health - Health check")
        print("=" * 50)
        print("⚠️ Binding to 127.0.0.1 (localhost only)")
        print(" Access via proxy at http://localhost:6060 (if configured)")
        print("=" * 50)
        app.run(host='127.0.0.1', port=5001, debug=False)