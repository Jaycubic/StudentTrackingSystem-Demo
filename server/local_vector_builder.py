"""
local_vector_builder.py

Continuous background service that:
1. Connects to the MySQL database (StudentData table).
2. Fetches student records.
3. Converts records into descriptive text chunks.
4. Embds them using a local HuggingFace model.
5. Updates a local ChromaDB vector store for the chatbot to consume.

Runs indefinitely, polling every 5 minutes.
"""

import time
import pymysql
import os
from datetime import datetime
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_chroma import Chroma
from langchain_core.documents import Document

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

def get_db_connection():
    """Establish and return a database connection."""
    try:
        return pymysql.connect(**DB_CONFIG)
    except Exception as e:
        print(f"[Error] Database connection failed: {e}")
        return None

def fetch_all_students(conn):
    """Fetch all relevant student data from MySQL."""
    query = """
    SELECT 
        `Student Cvue No.` as cvue, 
        `Student Name` as name, 
        Batch, 
        `RC Name` as rc, 
        Gender, 
        `Email ID` as email, 
        HomeTown
    FROM studentdata
    WHERE `Student Name` IS NOT NULL
    """
    try:
        with conn.cursor() as cursor:
            cursor.execute(query)
            return cursor.fetchall()
    except Exception as e:
        print(f"[Error] Failed to fetch students: {e}")
        return []

def create_documents(student_records):
    """Convert DB records to LangChain Documents."""
    documents = []
    for s in student_records:
        # Create a natural language description
        content = (
            f"Student Profile:\n"
            f"Name: {s.get('name', 'Unknown')}\n"
            f"CVUE Number: {s.get('cvue', 'Unknown')}\n"
            f"Batch: {s.get('batch', 'Unknown')}\n"
            f"Residential College (RC): {s.get('rc', 'Unknown')}\n"
            f"Gender: {s.get('Gender', 'Unknown')}\n" # Note: Key is 'Gender' in SQL fetch above, but let's be safe
            f"Email: {s.get('email', 'Unknown')}\n"
            f"Hometown: {s.get('HomeTown', 'Unknown')}"
        )
        
        # Metadata for filtering if needed
        metadata = {
            "source": "student_db",
            "cvue": s.get('cvue'),
            "type": "student_profile"
        }
        
        documents.append(Document(page_content=content, metadata=metadata))
    return documents

def main():
    print(f"[{datetime.now()}] Starting Local Vector Builder Service...")
    print(f"[{datetime.now()}] Embedding Model: {EMBEDDING_MODEL}")
    print(f"[{datetime.now()}] Vector DB Path: {VECTOR_DB_DIR}")

    # Initialize Embeddings
    try:
        embeddings = HuggingFaceEmbeddings(model_name=EMBEDDING_MODEL)
    except Exception as e:
        print(f"[Fatal] Failed to load embedding model: {e}")
        return

    # Main Loop
    while True:
        conn = get_db_connection()
        if conn:
            print(f"[{datetime.now()}] Connected to DB. Fetching data...")
            students = fetch_all_students(conn)
            conn.close()

            if students:
                print(f"[{datetime.now()}] Fetched {len(students)} student records. converting to vectors...")
                docs = create_documents(students)
                
                # Initialize/Update Vector Store
                # Note: For simplicity in this loop, we are re-indexing. 
                # In production with massive data, checking diffs would be better.
                # However, Chroma handles upserts reasonably well if IDs are managed, 
                # but here we rely on content.
                
                try:
                    vectorstore = Chroma.from_documents(
                        documents=docs,
                        embedding=embeddings,
                        persist_directory=VECTOR_DB_DIR
                    )
                    print(f"[{datetime.now()}] Vector Store updated successfully.")
                except Exception as e:
                    print(f"[Error] Failed to update Vector Store: {e}")
            else:
                print(f"[{datetime.now()}] No students found or DB empty.")
        
        print(f"[{datetime.now()}] Sleeping for {POLL_INTERVAL_SECONDS} seconds...")
        time.sleep(POLL_INTERVAL_SECONDS)

if __name__ == "__main__":
    main()
