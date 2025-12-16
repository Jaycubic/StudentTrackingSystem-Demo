"""
local_vector_builder.py

Background service for diff-based vector updates:
- Tracks last_update_timestamp in a local file.
- Fetches only changed students (updatedAt > last_update).
- Upserts to ChromaDB with IDs = f'student_{cvue}'.
- Runs as daemon: poll every 300s.
- Error recovery: Full re-index if corrupt (manual flag).
"""

import time
import pymysql
import os
from datetime import datetime
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_chroma import Chroma
from langchain_core.documents import Document
import json

# --- Configuration ---
DB_CONFIG = {
    'host': 'localhost',
    'port': 3306,
    'user': 'root',
    'password': '',
    'database': 'studenttracking',
    'charset': 'utf8mb4',
    'cursorclass': pymysql.cursors.DictCursor
}

VECTOR_DB_DIR = "./vector_db"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"
POLL_INTERVAL_SECONDS = 300  # 5 minutes
LAST_UPDATE_FILE = "./last_update_timestamp.json"
FULL_REINDEX_FLAG = "./full_reindex.flag"  # Touch this file to force full re-index

def get_db_connection():
    """Establish and return a database connection."""
    try:
        return pymysql.connect(**DB_CONFIG)
    except Exception as e:
        print(f"[Error] Database connection failed: {e}")
        return None

def load_last_update():
    """Load last_update_timestamp from file."""
    if os.path.exists(LAST_UPDATE_FILE):
        try:
            with open(LAST_UPDATE_FILE, 'r') as f:
                data = json.load(f)
                return datetime.fromisoformat(data['timestamp'])
        except Exception as e:
            print(f"[Warning] Failed to load last_update: {e}. Forcing full re-index.")
            return None
    return None

def save_last_update(timestamp):
    """Save last_update_timestamp to file."""
    try:
        with open(LAST_UPDATE_FILE, 'w') as f:
            json.dump({'timestamp': timestamp.isoformat()}, f)
    except Exception as e:
        print(f"[Error] Failed to save last_update: {e}")

def should_full_reindex():
    """Check if full re-index flag is set."""
    return os.path.exists(FULL_REINDEX_FLAG)

def clear_full_reindex_flag():
    """Remove full re-index flag."""
    if os.path.exists(FULL_REINDEX_FLAG):
        os.remove(FULL_REINDEX_FLAG)

def fetch_changed_students(conn, last_update=None, full_reindex=False):
    """Fetch changed students (WHERE updatedAt > last_update) or all if full."""
    if full_reindex:
        query = """
        SELECT 
            `Student Cvue No.` as cvue, 
            `Student Name` as name, 
            Batch, 
            `RC Name` as rc, 
            Gender, 
            `Email ID` as email, 
            HomeTown, updatedAt
        FROM studentdata
        WHERE `Student Name` IS NOT NULL
        """
        params = ()
    else:
        if last_update is None:
            return []  # Should not happen
        query = """
        SELECT 
            `Student Cvue No.` as cvue, 
            `Student Name` as name, 
            Batch, 
            `RC Name` as rc, 
            Gender, 
            `Email ID` as email, 
            HomeTown, updatedAt
        FROM studentdata
        WHERE `Student Name` IS NOT NULL AND updatedAt > %s
        """
        params = (last_update,)
    
    try:
        with conn.cursor() as cursor:
            cursor.execute(query, params)
            return cursor.fetchall()
    except Exception as e:
        print(f"[Error] Failed to fetch students: {e}")
        return []

def create_documents(student_records):
    """Convert DB records to LangChain Documents with metadata."""
    documents = []
    for s in student_records:
        content = (
            f"Student Profile:\n"
            f"Name: {s.get('name', 'Unknown')}\n"
            f"CVUE Number: {s.get('cvue', 'Unknown')}\n"
            f"Batch: {s.get('Batch', 'Unknown')}\n"
            f"Residential College (RC): {s.get('rc', 'Unknown')}\n"
            f"Gender: {s.get('Gender', 'Unknown')}\n"
            f"Email: {s.get('email', 'Unknown')}\n"
            f"Hometown: {s.get('HomeTown', 'Unknown')}"
        )
        
        metadata = {
            'cvue': s.get('cvue'),
            'last_updated': datetime.now().isoformat()
        }
        
        doc = Document(page_content=content, metadata=metadata)
        doc.metadata['id'] = f"student_{s.get('cvue')}"  # For upsert ID
        documents.append(doc)
    return documents

def update_vector_store(docs, embeddings):
    """Upsert documents to ChromaDB."""
    try:
        # Load existing store
        vectorstore = Chroma(
            persist_directory=VECTOR_DB_DIR,
            embedding_function=embeddings
        )
        # Upsert with IDs
        vectorstore.add_documents(docs, ids=[d.metadata['id'] for d in docs])
        vectorstore.persist()
        print(f"[Update] Re-embedded {len(docs)} changed students.")
        return True
    except Exception as e:
        print(f"[Error] Failed to update Vector Store: {e}")
        return False

def main():
    print(f"[{datetime.now()}] Starting Local Vector Builder Service (Diff-based)...")
    print(f"[{datetime.now()}] Embedding Model: {EMBEDDING_MODEL}")
    print(f"[{datetime.now()}] Vector DB Path: {VECTOR_DB_DIR}")

    try:
        embeddings = HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL)
    except Exception as e:
        print(f"[Fatal] Failed to load embedding model: {e}")
        return

    # Main Loop
    while True:
        full_reindex = should_full_reindex()
        if full_reindex:
            print(f"[{datetime.now()}] Full re-index triggered.")
            clear_full_reindex_flag()
            last_update = None
        else:
            last_update = load_last_update()
            if last_update:
                print(f"[{datetime.now()}] Last update: {last_update}. Fetching changes...")
            else:
                print(f"[{datetime.now()}] No last_update. Doing initial full index.")
                full_reindex = True

        conn = get_db_connection()
        if conn:
            students = fetch_changed_students(conn, last_update, full_reindex)
            conn.close()

            if students:
                print(f"[{datetime.now()}] Fetched {len(students)} changed student records.")
                docs = create_documents(students)
                if update_vector_store(docs, embeddings):
                    save_last_update(datetime.now())
            else:
                print(f"[{datetime.now()}] No updates needed.")
        
        print(f"[{datetime.now()}] Sleeping for {POLL_INTERVAL_SECONDS} seconds...")
        time.sleep(POLL_INTERVAL_SECONDS)

if __name__ == "__main__":
    main()