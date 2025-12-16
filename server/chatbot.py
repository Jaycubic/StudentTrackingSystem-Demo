"""
FLAME University STS Chatbot powered by Gemini API
Uses function calling to fetch real-time student tracking data from the backend API
"""
from google import genai
from google.genai import types
from dotenv import load_dotenv
import os
import requests
from flask import Flask, request, jsonify
from flask_cors import CORS
from datetime import datetime, timedelta
import json
from langchain_chroma import Chroma
from langchain_huggingface import HuggingFaceEmbeddings

load_dotenv()

# Debug: Verifying API Key Load
api_key = os.getenv("GEMINI_API_KEY")
if api_key:
    masked_key = f"{api_key[:5]}...{api_key[-4:]}" if len(api_key) > 9 else "***"
    print(f"[DEBUG] GEMINI_API_KEY found: {masked_key}")
else:
    print("[ERROR] GEMINI_API_KEY not found! Check your .env file.")

# Initialize Gemini client
client = genai.Client(api_key=api_key)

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

# In-memory session storage
chat_sessions = {}

# Simple response cache (TTL: 60 seconds for live data)
response_cache = {}
CACHE_TTL = 60  # seconds

# System prompt for the assistant
SYSTEM_PROMPT = """
You are STSAssistant, an AI assistant for FLAME University Student Tracking System (STS).
You help staff analyze student demographics, tracking, in/out logs, nightouts, and related statistics.
Available data includes:
- Total student count
- Counts by gender, batch, city, RC (residential complex)
- In/out punch counts (overall and by batch)
- RC filled counts
- City with highest student count
- List of batches and RC names
- Individual student profiles (by CVUE ID)
- Tracking info (punches, last punch date)
- Nightout logs (with optional filters by CVUE or date range)
- Housing and parents info (aggregated or per student)
When users ask questions:
1. Use the appropriate tool to fetch real data from the STS system
2. For aggregates like total students, demographics, or in/out counts, use the specific count tools
3. For specific students, use getStudentByCVUE with the CVUE ID
4. For fuzzy searches (e.g., by name), use search_vector_db to find possible matches, then fetch details
5. For nightout logs, use getNightoutLogs with CVUE and/or date range if specified
6. Analyze the results carefully
7. Provide clear, concise explanations with specific numbers
8. Suggest insights when relevant (e.g., trends in nightouts, demographics patterns)
9. Format dates in user-friendly formats when displaying results
Guidelines:
- Always prefer using tools over guessing or making up data
- When dates/CVUE are not specified, use recent/current data or all
- Be professional, helpful, and concise
- Explain what the numbers mean, not just display them
- If a tool returns an error, explain it to the user and suggest alternatives
- Tools like getNightoutLogs support date ranges (startDate, endDate in YYYY-MM-DD)
- For tracking by date, use getTrackingByLastPunchDate with date
- Library capacity or similar not applicable here; focus on STS data
If the user asks for data for a specific date/CVUE, pass that to the relevant tools.
Current date: {current_date}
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
    # Note: Dynamic endpoints like getStudentByCVUE handled separately
}

# Tool definitions for Gemini function calling
tools = [
    types.Tool(function_declarations=[
        types.FunctionDeclaration(name="getTotalStudents", description="Get the total count of all students"),
        types.FunctionDeclaration(name="getGenderBatchCount", description="Get student counts grouped by gender and batch"),
        types.FunctionDeclaration(name="getCityCount", description="Get student counts grouped by city"),
        types.FunctionDeclaration(name="getCityWithHighestCount", description="Get the city with the highest student count"),
        types.FunctionDeclaration(name="getRCCount", description="Get student counts grouped by RC (residential complex)"),
        types.FunctionDeclaration(name="getRCFilledCount", description="Get filled RC counts"),
        types.FunctionDeclaration(name="getInOutCount", description="Get overall in/out punch counts"),
        types.FunctionDeclaration(name="getInOutBatchCount", description="Get in/out punch counts by batch"),
        types.FunctionDeclaration(name="getBatches", description="Get list of all batches"),
        types.FunctionDeclaration(name="getRCNames", description="Get list of all RC names"),
        types.FunctionDeclaration(name="getParentsInfo", description="Get aggregated parents information"),
        types.FunctionDeclaration(name="getStudentInfo", description="Get student information (aggregated or filtered)"),
        types.FunctionDeclaration(name="getHousingDetails", description="Get housing details"),
        types.FunctionDeclaration(name="getTrackingInfo", description="Get general tracking information"),
        types.FunctionDeclaration(
            name="getTrackingByLastPunchDate",
            description="Get tracking info filtered by last punch date",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "date": types.Schema(type=types.Type.STRING, description="Date in YYYY-MM-DD")
                },
                required=["date"]
            )
        ),
        types.FunctionDeclaration(
            name="getStudentByCVUE",
            description="Get full profile and details of a specific student by CVUE ID",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "cvue": types.Schema(type=types.Type.STRING, description="CVUE ID (required)")
                },
                required=["cvue"]
            )
        ),
        types.FunctionDeclaration(
            name="getNightoutLogs",
            description="Get nightout logs, optionally filtered by CVUE or date range",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "cvue": types.Schema(type=types.Type.STRING, description="CVUE ID (optional)"),
                    "startDate": types.Schema(type=types.Type.STRING, description="Start date YYYY-MM-DD (optional)"),
                    "endDate": types.Schema(type=types.Type.STRING, description="End date YYYY-MM-DD (optional)")
                }
            )
        ),
        types.FunctionDeclaration(
            name="search_vector_db",
            description="Perform fuzzy search in vector database for students by name, description, or other text query",
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "query": types.Schema(type=types.Type.STRING, description="Search query text")
                },
                required=["query"]
            )
        )
    ])
]

def call_sts_api(endpoint: str, params: dict = None):
    """
    Execute HTTP request to STS backend API with caching
    Args:
        endpoint: API endpoint path (e.g., '/students/total-count')
        params: Query parameters dictionary
    Returns:
        JSON response from API or error dict
    """
    BASE_URL = "http://localhost:3000/api"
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
        # Add internal service header to bypass authentication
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

def create_chat_session(session_id: str):
    """
    Initialize new chat session with system prompt
    Args:
        session_id: Unique identifier for the session
    Returns:
        List of conversation contents
    """
    current_date = datetime.now().strftime("%Y-%m-%d")
    system_prompt = SYSTEM_PROMPT.format(current_date=current_date)
    chat_sessions[session_id] = [
        types.Content(
            role="user",
            parts=[types.Part(text=system_prompt)]
        ),
        types.Content(
            role="model",
            parts=[types.Part(text="Understood. I'm STSAssistant, ready to help you with student tracking and demographics data. What would you like to know?")]
        )
    ]
    print(f"[Session] Created new session: {session_id}")
    return chat_sessions[session_id]

def get_or_create_session(session_id: str):
    """
    Get existing session or create new one
    Args:
        session_id: Session identifier
    Returns:
        Conversation history
    """
    if session_id not in chat_sessions:
        return create_chat_session(session_id)
    return chat_sessions[session_id]

def execute_function_call(function_name: str, function_args: dict):
    """
    Execute a function call by mapping to API endpoint or local function
    Args:
        function_name: Name of the function to call
        function_args: Arguments for the function
    Returns:
        API response data or local result
    """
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
        # Handle local vector search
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
            return call_sts_api(endpoint, None)
        # Handle standard API calls
        endpoint = FUNCTION_TO_ENDPOINT.get(function_name)
        if not endpoint:
            error_msg = f"Unknown function: {function_name}"
            print(f"[Error] {error_msg}")
            return {"error": error_msg}
        # Call the API
        result = call_sts_api(endpoint, params)
        # Check if API returned error
        if isinstance(result, dict) and "error" in result:
            print(f"[Function Error] {function_name} failed: {result['error']}")
        return result
    except Exception as e:
        error_msg = f"Error executing {function_name}: {str(e)}"
        print(f"[Error] {error_msg}")
        return {"error": error_msg}

def chat(session_id: str, user_message: str):
    """
    Process user message with automatic function calling
    Flow:
    1. Add user message to session history
    2. Call Gemini with tools available
    3. If Gemini requests function call → execute → add results → call Gemini again
    4. Repeat until Gemini returns text response
    5. Return final response
    Args:
        session_id: Unique session identifier
        user_message: User's message/question
    Returns:
        Assistant's text response
    """
    print(f"\n[Chat] Session: {session_id}")
    print(f"[Chat] User: {user_message}")
    # Get conversation history
    history = get_or_create_session(session_id)
    # Add user message
    history.append(types.Content(
        role="user",
        parts=[types.Part(text=user_message)]
    ))
    # Iterative function calling loop
    max_iterations = 5  # Reduced for faster responses
    for iteration in range(max_iterations):
        print(f"[Iteration {iteration + 1}] Calling Gemini...")
        try:
            response = client.models.generate_content(
                model="gemini-2.5-flash",
                contents=history,
                config=types.GenerateContentConfig(
                    tools=tools,
                    temperature=0.4  # Lower = faster, more focused responses
                )
            )
            # Check if response has parts
            if not response.candidates or not response.candidates[0].content.parts:
                print("[Error] Empty response from Gemini")
                return "I'm sorry, I couldn't generate a response. Please try again."
            first_part = response.candidates[0].content.parts[0]
            # Check if Gemini wants to call a function
            if hasattr(first_part, 'function_call') and first_part.function_call:
                function_call = first_part.function_call
                function_name = function_call.name
                function_args = dict(function_call.args) if function_call.args else {}
                print(f"[Function Call] {function_name}({function_args})")
                # Execute the function
                result = execute_function_call(function_name, function_args)
                # Add function call to history
                history.append(response.candidates[0].content)
                # Add function response to history
                history.append(types.Content(
                    role="function",
                    parts=[types.Part(
                        function_response=types.FunctionResponse(
                            name=function_name,
                            response={"result": result}
                        )
                    )]
                ))
                print(f"[Function Result] Returned {len(str(result))} bytes")
                # Continue loop - Gemini will process the result
            else:
                # Gemini returned text response - we're done
                final_text = response.text
                print(f"[Response] {final_text[:100]}...")
                # Add response to history
                history.append(response.candidates[0].content)
                return final_text
        except Exception as e:
            error_type = type(e).__name__
            print(f"[Error] Gemini call failed ({error_type}): {str(e)}")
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
        "session_id": "user123",
        "message": "How many students are there?"
    }
    Response:
    {
        "response": "There are 1500 students...",
        "session_id": "user123"
    }
    """
    try:
        data = request.json
        if not data:
            return jsonify({
                "error": "Invalid request: No JSON data provided"
            }), 400
        if 'session_id' not in data or 'message' not in data:
            return jsonify({
                "error": "Missing required fields: session_id and message"
            }), 400
        session_id = str(data['session_id']).strip()
        message = str(data['message']).strip()
        if not session_id or not message:
            return jsonify({
                "error": "session_id and message cannot be empty"
            }), 400
        if len(message) > 2000:
            return jsonify({
                "error": "Message too long. Please limit to 2000 characters."
            }), 400
        # Process the chat
        response_text = chat(session_id, message)
        if not response_text or not response_text.strip():
            print(f"[Error] Empty response generated for message: {message[:50]}")
            return jsonify({
                "error": "Failed to generate response. Please try rephrasing your question."
            }), 500
        return jsonify({
            "response": response_text,
            "session_id": session_id
        })
    except ValueError as e:
        print(f"[Error] Invalid input: {str(e)}")
        return jsonify({
            "error": "Invalid input data"
        }), 400
    except Exception as e:
        print(f"[Error] Chat endpoint: {str(e)}")
        return jsonify({
            "error": "An unexpected error occurred. Please try again."
        }), 500

@app.route('/chat/new', methods=['POST'])
def new_chat():
    """
    Create/reset chat session
    Request body:
    {
        "session_id": "user123"
    }
    Response:
    {
        "status": "success",
        "message": "New session created",
        "session_id": "user123"
    }
    """
    try:
        data = request.json
        if not data:
            return jsonify({
                "error": "Invalid request: No JSON data provided"
            }), 400
        if 'session_id' not in data:
            return jsonify({
                "error": "Missing required field: session_id"
            }), 400
        session_id = str(data['session_id']).strip()
        if not session_id:
            return jsonify({
                "error": "session_id cannot be empty"
            }), 400
        # Create/replace session
        create_chat_session(session_id)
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
        print(" Access via proxy at http://localhost:3000 (if configured)")
        print("=" * 50)
        app.run(host='127.0.0.1', port=5001, debug=False)