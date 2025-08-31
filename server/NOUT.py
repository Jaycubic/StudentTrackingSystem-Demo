#!/usr/bin/env python3
"""
fetch_csv_to_db.py - robust version tailored to your schema (uses SQLAlchemy inspector).

Usage:
  ENV_PATH="/path/to/.env" DEBUG=1 python3 fetch_csv_to_db.py
"""

import os
import base64
import io
import re
import sys
from datetime import datetime
from urllib.parse import quote_plus

import pandas as pd
from dotenv import load_dotenv
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from sqlalchemy import create_engine, text, inspect
from sqlalchemy.exc import SQLAlchemyError

# --- load .env ---
env_path = os.getenv("ENV_PATH", ".env")
load_dotenv(env_path)

# ---- Configuration from env ----
DATABASE_URL = os.getenv("DATABASE_URL")
DB_DIALECT = os.getenv("DB_DIALECT", "mysql")
DB_USER = os.getenv("DB_USER")
DB_PASS = os.getenv("DB_PASS") or os.getenv("DB_PASSWORD")
DB_HOST = os.getenv("DB_HOST")
DB_PORT = os.getenv("DB_PORT")
DB_NAME = os.getenv("DB_NAME")

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET")

SEARCH_SUBJECT = os.getenv("SEARCH_SUBJECT", "Report results (Night-out request today)")
SEARCH_FROM = os.getenv("SEARCH_FROM", "salesforce.admin@flame.edu.in")
TABLE_NAME = os.getenv("TABLE_NAME")
TO_SQL_IF_EXISTS = os.getenv("TO_SQL_IF_EXISTS", "append")
GMAIL_USER_EMAIL = os.getenv("GMAIL_USER_EMAIL")

USER_TABLE = os.getenv("USER_TABLE")         # explicit table name (e.g. Users)
USER_ID_COL = os.getenv("USER_ID_COL", "id")
USER_EMAIL_COL = os.getenv("USER_EMAIL_COL", "email")
DEBUG = os.getenv("DEBUG", "0") == "1"

def make_engine():
    if DATABASE_URL:
        return create_engine(DATABASE_URL)
    if not (DB_USER and DB_PASS is not None and DB_HOST and DB_PORT and DB_NAME):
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

def row_to_dict(r):
    """Convert SQLAlchemy row/rowproxy/etc into a plain dict safely."""
    if r is None:
        return None
    # preferred: Row has _mapping attribute (SQLAlchemy 1.4+)
    try:
        mapping = getattr(r, "_mapping", None)
        if mapping is not None:
            return dict(mapping)
    except Exception:
        pass
    # fallback: if it's already a dict-like
    try:
        if isinstance(r, dict):
            return dict(r)
    except Exception:
        pass
    # fallback: if it has keys() (Row object usually does)
    try:
        if hasattr(r, "keys"):
            return {k: r[k] for k in r.keys()}
    except Exception:
        pass
    # last-resort: try to convert sequence of pairs
    try:
        return dict(list(r))
    except Exception:
        # give up gracefully
        return None

def find_user_row_with_refresh_token(engine):
    """
    Robust detection:
      - If USER_TABLE set, use it (case-sensitive)
      - Else try to find actual table named 'Users' (case-insensitive) via inspector
      - If GMAIL_USER_EMAIL set, prefer exact email row
      - Else pick the most recent row (ORDER BY id DESC) where refresh_token IS NOT NULL
    Returns dict or None.
    """
    inspector = inspect(engine)
    try:
        tables = inspector.get_table_names()
    except Exception as e:
        if DEBUG:
            print("Inspector get_table_names() error:", e)
        tables = []

    if DEBUG:
        print("Detected tables:", tables)

    # Resolve table name to use
    table_to_try = None
    if USER_TABLE:
        if USER_TABLE in tables:
            table_to_try = USER_TABLE
        else:
            # try case-insensitive match
            for t in tables:
                if t.lower() == USER_TABLE.lower():
                    table_to_try = t
                    break
    else:
        # prefer exact 'Users' (your project uses 'Users' capitalized)
        for prefer in ("Users", "users", "User", "user"):
            for t in tables:
                if t == prefer:
                    table_to_try = t
                    break
            if table_to_try:
                break
        # fallback: find any table that has refresh_token column
        if not table_to_try:
            for t in tables:
                try:
                    cols = [c["name"] for c in inspector.get_columns(t)]
                except Exception:
                    cols = []
                if any(rc in cols for rc in ("refresh_token", "refreshToken", "refreshtoken")):
                    table_to_try = t
                    break

    if not table_to_try:
        if DEBUG:
            print("No candidate users table found via inspector. Tables:", tables)
        return None

    if DEBUG:
        print("Using users table:", table_to_try)
    try:
        columns = [c["name"] for c in inspector.get_columns(table_to_try)]
    except Exception:
        columns = []
    if DEBUG:
        print(f"Columns in {table_to_try}:", columns)

    # Determine refresh column name
    refresh_col = next((c for c in ("refresh_token","refreshToken","refreshtoken","refresh_tokens") if c in columns), None)
    access_col = next((c for c in ("access_token","accessToken") if c in columns), None)
    expiry_col = next((c for c in ("expiry_date","expiryDate","expiry") if c in columns), None)
    email_col = USER_EMAIL_COL if USER_EMAIL_COL in columns else next((c for c in ("email","Email","user_email") if c in columns), None)
    id_col = USER_ID_COL if USER_ID_COL in columns else next((c for c in ("id","ID") if c in columns), None)

    if DEBUG:
        print("Resolved columns -> id:", id_col, "email:", email_col, "refresh:", refresh_col, "access:", access_col, "expiry:", expiry_col)

    if not refresh_col:
        if DEBUG:
            print("No refresh token column found in table", table_to_try)
        return None

    # Build SQL and fetch
    with engine.connect() as conn:
        try:
            if GMAIL_USER_EMAIL and email_col:
                sql = text(
                    f"SELECT {id_col or 'NULL'} as id, {email_col} as email, {refresh_col} as refresh_token, "
                    f"{access_col or 'NULL'} as access_token, {expiry_col or 'NULL'} as expiry_date "
                    f"FROM `{table_to_try}` WHERE {email_col} = :em LIMIT 1"
                )
                r = conn.execute(sql, {"em": GMAIL_USER_EMAIL}).fetchone()
                if DEBUG:
                    print("Raw fetched row (by email):", r)
                rd = row_to_dict(r)
                if rd:
                    return rd
                # not found by email or conversion failed; continue to find any with refresh token

            # find most recent non-null refresh_token
            sql = text(
                f"SELECT {id_col or 'NULL'} as id, {email_col or 'NULL'} as email, {refresh_col} as refresh_token, "
                f"{access_col or 'NULL'} as access_token, {expiry_col or 'NULL'} as expiry_date "
                f"FROM `{table_to_try}` WHERE {refresh_col} IS NOT NULL ORDER BY {id_col or refresh_col} DESC LIMIT 1"
            )
            r = conn.execute(sql).fetchone()
            if DEBUG:
                print("Raw fetched row (by refresh_token):", r)
            rd = row_to_dict(r)
            if rd:
                return rd
        except SQLAlchemyError as e:
            if DEBUG:
                print("SQLAlchemy error while querying users table:", e)
            return None
    return None

# Gmail helpers (unchanged)
def find_latest_message_with_csv(service, user_id="me", subject=SEARCH_SUBJECT, from_addr=SEARCH_FROM):
    q = f'has:attachment subject:"{subject}"'
    if from_addr:
        q += f' from:{from_addr}'
    resp = service.users().messages().list(userId=user_id, q=q, maxResults=20).execute()
    msgs = resp.get("messages", [])
    if not msgs:
        return None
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

    def walk(parts):
        for p in parts:
            filename = p.get("filename")
            body = p.get("body", {})
            if filename and filename.lower().endswith(".csv"):
                att_id = body.get("attachmentId")
                if att_id:
                    return (filename, att_id)
            if p.get("parts"):
                found = walk(p.get("parts"))
                if found:
                    return found
        return None

    return walk(parts)

def download_attachment(service, message_id, attachment_id, user_id="me"):
    att = service.users().messages().attachments().get(userId=user_id, messageId=message_id, id=attachment_id).execute()
    data = att.get("data")
    if not data:
        return None
    raw = base64.urlsafe_b64decode(data.encode("utf-8"))
    return raw

def sanitize_table_name(s):
    s = re.sub(r"[^\w]+", "_", s).strip("_").lower()
    return s or "imported_csv"

def main():
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        print("ERROR: Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in env.")
        print("ENV_PATH used:", env_path)
        sys.exit(1)

    if DEBUG:
        print("DB dialect:", DB_DIALECT)
        print("SEARCH_SUBJECT:", SEARCH_SUBJECT)
        print("SEARCH_FROM:", SEARCH_FROM)
        print("GMAIL_USER_EMAIL:", GMAIL_USER_EMAIL)
        print("USER_TABLE override:", USER_TABLE)

    engine = make_engine()

    # locate user row
    user_row = find_user_row_with_refresh_token(engine)
    if not user_row:
        print("No user row with refresh_token found in the database.")
        print("Use DEBUG=1 to list tables/columns, or set USER_TABLE / GMAIL_USER_EMAIL env vars.")
        sys.exit(1)

    print("Found user row:", user_row.get("email") or user_row.get("id"))
    if not user_row.get("refresh_token"):
        print("Found row but refresh_token is NULL. You must complete Google Sign-In consent for that user so refresh_token is stored.")
        sys.exit(1)

    refresh_tok = user_row.get("refresh_token")

    creds = Credentials(
        token=None,
        refresh_token=refresh_tok,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET,
        scopes=["https://www.googleapis.com/auth/gmail.readonly"],
    )

    try:
        creds.refresh(Request())
    except Exception as e:
        print("Failed to refresh credentials:", e)
        print("If refresh token is invalid/revoked, re-run Google Sign-In (consent) for that account and ensure refresh_token gets saved to DB.")
        sys.exit(1)

    service = build("gmail", "v1", credentials=creds, cache_discovery=False)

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
        text = raw.decode("utf-8", errors="replace")
        df = pd.read_csv(io.StringIO(text))
    except Exception as e:
        print("Failed to parse CSV into DataFrame:", e)
        sys.exit(1)

    if TABLE_NAME:
        table_name = TABLE_NAME
    else:
        subject_safe = sanitize_table_name(SEARCH_SUBJECT)
        dt_suffix = datetime.utcnow().strftime("%Y%m%d")
        table_name = f"{subject_safe}_{dt_suffix}"

    try:
        df.to_sql(table_name, engine, if_exists=TO_SQL_IF_EXISTS, index=False)
        print(f"Successfully wrote {len(df)} rows to table '{table_name}' (if_exists={TO_SQL_IF_EXISTS}).")
    except Exception as e:
        print("Failed to write DataFrame to DB:", e)
        sys.exit(1)

if __name__ == "__main__":
    main()
