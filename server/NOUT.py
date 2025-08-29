#!/usr/bin/env python3
"""
fetch_csv_to_db.py

- Finds a user in your DB who has a gmail refresh_token stored (saved by your authController).
- Uses that refresh_token to refresh an access token.
- Finds the latest mail matching SUBJECT and (optionally) FROM_EMAIL with attachments.
- Downloads the CSV attachment, parses with pandas and writes to the DB using SQLAlchemy.

Env vars (recommended):
  DATABASE_URL                # optional; if absent, will use DB_DIALECT/DB_USER/DB_PASS/DB_HOST/DB_PORT/DB_NAME
  DB_DIALECT                  # 'postgresql' (default) or 'mysql' or 'sqlite'
  DB_USER
  DB_PASS
  DB_HOST
  DB_PORT
  DB_NAME

  # Google client credentials (same as your Node app)
  GOOGLE_CLIENT_ID
  GOOGLE_CLIENT_SECRET

  # Email selection & db table settings
  SEARCH_SUBJECT              # default: Report results (Night-out request today)
  SEARCH_FROM                 # optional: restrict by sender e.g. salesforce.admin@flame.edu.in
  TABLE_NAME                  # optional: table to write to (default derived from subject)
  TO_SQL_IF_EXISTS            # 'append' (default) or 'replace'

  # Optional: tune which DB user row to use
  GMAIL_USER_EMAIL            # optional: explicitly select the user row by email (the account that did OAuth consent)

Usage:
  python3 fetch_csv_to_db.py
"""

import os
import base64
import io
import re
import sys
from datetime import datetime
from urllib.parse import quote_plus

import pandas as pd
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from sqlalchemy import create_engine, text
from sqlalchemy.engine.url import make_url

# ---- Configuration from env ----
DATABASE_URL = os.getenv("DATABASE_URL")
DB_DIALECT = os.getenv("DB_DIALECT", "postgresql")
DB_USER = os.getenv("DB_USER")
DB_PASS = os.getenv("DB_PASS")
DB_HOST = os.getenv("DB_HOST")
DB_PORT = os.getenv("DB_PORT")
DB_NAME = os.getenv("DB_NAME")

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET")

SEARCH_SUBJECT = os.getenv("SEARCH_SUBJECT", "Report results (Night-out request today)")
SEARCH_FROM = os.getenv("SEARCH_FROM", "salesforce.admin@flame.edu.in")
TABLE_NAME = os.getenv("TABLE_NAME")
TO_SQL_IF_EXISTS = os.getenv("TO_SQL_IF_EXISTS", "append")  # append or replace
GMAIL_USER_EMAIL = os.getenv("GMAIL_USER_EMAIL")  # optional: pick explicit user from users table

# Helper
def make_engine():
    if DATABASE_URL:
        return create_engine(DATABASE_URL)
    if not (DB_USER and DB_PASS and DB_HOST and DB_PORT and DB_NAME):
        raise RuntimeError("Database connection info not provided. Set DATABASE_URL or DB_USER/DB_PASS/DB_HOST/DB_PORT/DB_NAME")
    dialect = DB_DIALECT.lower()
    if dialect.startswith("postgres"):
        url = f"postgresql+psycopg2://{DB_USER}:{quote_plus(DB_PASS)}@{DB_HOST}:{DB_PORT}/{DB_NAME}"
    elif dialect.startswith("mysql"):
        url = f"mysql+pymysql://{DB_USER}:{quote_plus(DB_PASS)}@{DB_HOST}:{DB_PORT}/{DB_NAME}"
    elif dialect == "sqlite":
        url = f"sqlite:///{DB_NAME}"
    else:
        raise RuntimeError("Unsupported DB_DIALECT. Use 'postgresql' or 'mysql' or 'sqlite'.")
    return create_engine(url, pool_pre_ping=True)

def find_user_row_with_refresh_token(conn):
    """
    Tries several likely table names/column names to find a user row with refresh_token present.
    Returns a dict with keys: id, email, refresh_token, access_token, expiry_date
    """
    candidate_tables = ["users", "Users", "user", "User"]
    candidate_cols = [
        ("id", "email", "refresh_token", "access_token", "expiry_date"),
        ("id", "email", "refresh_token", "access_token", "expiry"),  # alternate
        ("id", "email", "refreshToken", "accessToken", "expiryDate"),  # camelCase possibility
    ]

    # If GMAIL_USER_EMAIL set, try to pick that exact email row
    for t in candidate_tables:
        for cols in candidate_cols:
            id_col, email_col, refresh_col, access_col, expiry_col = cols
            try:
                if GMAIL_USER_EMAIL:
                    sql = text(f"SELECT {id_col} as id, {email_col} as email, {refresh_col} as refresh_token, {access_col} as access_token, {expiry_col} as expiry_date FROM {t} WHERE {email_col} = :em LIMIT 1")
                    r = conn.execute(sql, {"em": GMAIL_USER_EMAIL}).fetchone()
                else:
                    sql = text(f"SELECT {id_col} as id, {email_col} as email, {refresh_col} as refresh_token, {access_col} as access_token, {expiry_col} as expiry_date FROM {t} WHERE {refresh_col} IS NOT NULL LIMIT 1")
                    r = conn.execute(sql).fetchone()
                if r:
                    return dict(r)
            except Exception:
                # table/column mismatch -> ignore and try next
                continue
    return None

def sanitize_table_name(s):
    s = re.sub(r"[^\w]+", "_", s).strip("_").lower()
    if not s:
        s = "imported_csv"
    return s

def find_latest_message_with_csv(service, user_id="me", subject=SEARCH_SUBJECT, from_addr=SEARCH_FROM):
    q = f'has:attachment subject:"{subject}"'
    if from_addr:
        q += f' from:{from_addr}'
    # list messages (small maxResults)
    resp = service.users().messages().list(userId=user_id, q=q, maxResults=10).execute()
    msgs = resp.get("messages", [])
    if not msgs:
        return None
    # fetch each message metadata and pick the one with largest internalDate
    best = None
    best_date = 0
    for m in msgs:
        msg = service.users().messages().get(userId=user_id, id=m["id"], format="metadata", metadataHeaders=[]).execute()
        internalDate = int(msg.get("internalDate", 0))
        if internalDate > best_date:
            best = m["id"]
            best_date = internalDate
    return best

def find_csv_attachment_in_message(service, message_id, user_id="me"):
    msg = service.users().messages().get(userId=user_id, id=message_id, format="full").execute()
    payload = msg.get("payload", {})
    parts = payload.get("parts", [])

    # recursive walker
    def walk(parts):
        for p in parts:
            filename = p.get("filename")
            body = p.get("body", {})
            mime = p.get("mimeType", "")
            if filename and filename.lower().endswith(".csv"):
                att_id = body.get("attachmentId")
                if att_id:
                    return (filename, att_id)
            # nested
            if p.get("parts"):
                found = walk(p.get("parts"))
                if found:
                    return found
        return None

    found = walk(parts)
    return found

def download_attachment(service, message_id, attachment_id, user_id="me"):
    att = service.users().messages().attachments().get(userId=user_id, messageId=message_id, id=attachment_id).execute()
    data = att.get("data")
    if not data:
        return None
    raw = base64.urlsafe_b64decode(data.encode("utf-8"))
    return raw

def main():
    # checks
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        print("ERROR: Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in env.")
        sys.exit(1)

    engine = make_engine()
    with engine.connect() as conn:
        user_row = find_user_row_with_refresh_token(conn)
        if not user_row:
            print("No user row with refresh_token found in the database. Make sure your authController stored refresh_token in the users table.")
            sys.exit(1)
        print("Found user row:", user_row.get("email") or user_row.get("id"))

    # refresh credentials using refresh_token
    refresh_tok = user_row.get("refresh_token")
    if not refresh_tok:
        print("Found user but refresh_token is empty.")
        sys.exit(1)

    creds = Credentials(
        token=None,
        refresh_token=refresh_tok,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET,
        scopes=["https://www.googleapis.com/auth/gmail.readonly"],
    )

    # Refresh to obtain access token
    try:
        creds.refresh(Request())
    except Exception as e:
        print("Failed to refresh credentials:", e)
        sys.exit(1)

    service = build("gmail", "v1", credentials=creds, cache_discovery=False)

    # find latest message
    message_id = find_latest_message_with_csv(service)
    if not message_id:
        print("No matching message found (subject/from/has:attachment).")
        sys.exit(0)

    found = find_csv_attachment_in_message(service, message_id)
    if not found:
        print("No CSV attachment found in the selected message.")
        sys.exit(0)

    filename, attachment_id = found
    raw = download_attachment(service, message_id, attachment_id)
    if not raw:
        print("Failed to download attachment.")
        sys.exit(1)

    try:
        # decode to text and read into pandas
        text = raw.decode("utf-8", errors="replace")
        df = pd.read_csv(io.StringIO(text))
    except Exception as e:
        print("Failed to parse CSV into DataFrame:", e)
        sys.exit(1)

    # determine table name
    if TABLE_NAME:
        table_name = TABLE_NAME
    else:
        # derive from subject and message date
        subject_safe = sanitize_table_name(SEARCH_SUBJECT)
        dt_suffix = datetime.utcnow().strftime("%Y%m%d")
        table_name = f"{subject_safe}_{dt_suffix}"

    # write to DB
    try:
        engine = make_engine()
        df.to_sql(table_name, engine, if_exists=TO_SQL_IF_EXISTS, index=False)
        print(f"Successfully wrote {len(df)} rows to table '{table_name}' (if_exists={TO_SQL_IF_EXISTS}).")
    except Exception as e:
        print("Failed to write DataFrame to DB:", e)
        sys.exit(1)

if __name__ == "__main__":
    main()
