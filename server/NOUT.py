#!/usr/bin/env python3
"""
nout_server.py

Continuous server + scheduler for nightly CSV import.
- Exposes a Flask status endpoint on port 8050.
- Background worker sleeps until the Asia/Kolkata window 22:50-23:10, stays active there,
  checks frequently for the latest matching email, downloads CSV, truncates target table and writes rows.
- Sends SMTP alert to ALERT_TO on errors.

Run:
  ENV_PATH=".env" DEBUG=1 python3 nout_server.py
Or under pm2:
  pm2 start nout_server.py --interpreter python3 --name nout --env production
"""
import os
import base64
import io
import re
import sys
import smtplib
import threading
import time
from email.message import EmailMessage
from datetime import datetime, timedelta, timezone
from urllib.parse import quote_plus

import pandas as pd
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from sqlalchemy import create_engine, text, inspect
from sqlalchemy.exc import SQLAlchemyError

# Try zoneinfo for proper tz handling
try:
    from zoneinfo import ZoneInfo
    KOLKATA_TZ = ZoneInfo("Asia/Kolkata")
except Exception:
    # fallback to fixed offset +05:30
    from datetime import timedelta as __td
    class SimpleTZ(timezone):
        def __init__(self):
            super().__init__(__td(hours=5, minutes=30))
    KOLKATA_TZ = SimpleTZ()

# load .env (ENV_PATH optional)
env_path = os.getenv("ENV_PATH", ".env")
load_dotenv(env_path)

# ---- config from env ----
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
TABLE_NAME = os.getenv("TABLE_NAME")  # nightout_report
GMAIL_USER_EMAIL = os.getenv("GMAIL_USER_EMAIL")

USER_TABLE = os.getenv("USER_TABLE")         # explicit table name (e.g. Users)
USER_ID_COL = os.getenv("USER_ID_COL", "id")
USER_EMAIL_COL = os.getenv("USER_EMAIL_COL", "email")
DEBUG = os.getenv("DEBUG", "0") == "1"

# new: which column stores the return date (default 'Return Date')
RETURN_DATE_COL = os.getenv("RETURN_DATE_COL", "Return Date")
# new: number of days to keep relative to today (default 1 => keep >= today - 1 day)
KEEP_DAYS = int(os.getenv("KEEP_DAYS", "1"))

# smtp
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", 587))
EMAIL_USER = os.getenv("EMAIL_USER")
EMAIL_PASS = os.getenv("EMAIL_PASS")
ALERT_TO = os.getenv("ALERT_TO", "jofrey.joseph@flame.edu.in")

# behavior tuning
ALLOWED_LAG_SECONDS = int(os.getenv("ALLOWED_LAG_SECONDS", 30 * 60))  # 30 mins
WINDOW_START = (22, 50)
WINDOW_END = (23, 10)
POLL_INTERVAL = int(os.getenv("POLL_INTERVAL", 20))  # seconds during window
STATUS_PORT = int(os.getenv("STATUS_PORT", 8050))

# global status (thread safe simple vars)
status_lock = threading.Lock()
status = {
    "last_run": None,
    "last_message_id": None,
    "last_internal_date": None,
    "last_status": "idle",
    "last_error": None,
    "running": False
}

app = Flask(__name__)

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

def send_alert_email(subject: str, body: str):
    if not EMAIL_USER or not EMAIL_PASS or not ALERT_TO:
        if DEBUG:
            print("Alert email not configured; not sending alert.")
        return
    try:
        msg = EmailMessage()
        msg["From"] = EMAIL_USER
        msg["To"] = ALERT_TO
        msg["Subject"] = subject
        msg.set_content(body)
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=30) as s:
            s.ehlo()
            s.starttls()
            s.login(EMAIL_USER, EMAIL_PASS)
            s.send_message(msg)
        if DEBUG:
            print("Alert sent:", subject)
    except Exception as e:
        print("Failed to send alert email:", e)
        if DEBUG:
            import traceback; traceback.print_exc()

def row_to_dict(r):
    if r is None:
        return None
    try:
        mapping = getattr(r, "_mapping", None)
        if mapping is not None:
            return dict(mapping)
    except Exception:
        pass
    try:
        if isinstance(r, dict):
            return dict(r)
    except Exception:
        pass
    try:
        if hasattr(r, "keys"):
            return {k: r[k] for k in r.keys()}
    except Exception:
        pass
    try:
        return dict(list(r))
    except Exception:
        return None

def ensure_meta_table(engine):
    with engine.begin() as conn:
        dialect = engine.dialect.name
        if dialect.startswith("mysql") or dialect == "mariadb":
            conn.execute(text("""
                CREATE TABLE IF NOT EXISTS email_import_meta (
                  id INT PRIMARY KEY,
                  last_message_id VARCHAR(255),
                  last_internal_date BIGINT,
                  updated_at DATETIME
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
            """))
        elif dialect.startswith("postgresql"):
            conn.execute(text("""
                CREATE TABLE IF NOT EXISTS email_import_meta (
                  id integer PRIMARY KEY,
                  last_message_id varchar(255),
                  last_internal_date bigint,
                  updated_at timestamp without time zone
                );
            """))
        else:
            conn.execute(text("""
                CREATE TABLE IF NOT EXISTS email_import_meta (
                  id integer PRIMARY KEY,
                  last_message_id text,
                  last_internal_date integer,
                  updated_at text
                );
            """))
        r = conn.execute(text("SELECT id FROM email_import_meta WHERE id = 1")).fetchone()
        if not r:
            conn.execute(text("INSERT INTO email_import_meta (id, last_message_id, last_internal_date, updated_at) VALUES (1, NULL, NULL, NULL)"))

def read_meta(engine):
    try:
        with engine.connect() as conn:
            r = conn.execute(text("SELECT last_message_id, last_internal_date FROM email_import_meta WHERE id = 1 LIMIT 1")).fetchone()
            if not r:
                return None, None
            rd = row_to_dict(r)
            return rd.get("last_message_id"), rd.get("last_internal_date")
    except Exception:
        return None, None

def update_meta(engine, message_id, internal_date_ms):
    with engine.begin() as conn:
        now_str = datetime.now().astimezone(KOLKATA_TZ).strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(text("UPDATE email_import_meta SET last_message_id = :mid, last_internal_date = :idt, updated_at = :now WHERE id = 1"),
                     {"mid": message_id, "idt": int(internal_date_ms), "now": now_str})

def find_user_row_with_refresh_token(engine):
    inspector = inspect(engine)
    try:
        tables = inspector.get_table_names()
    except Exception as e:
        if DEBUG:
            print("Inspector error:", e)
        tables = []

    table_to_try = None
    if USER_TABLE:
        for t in tables:
            if t.lower() == USER_TABLE.lower():
                table_to_try = t
                break
    else:
        for prefer in ("Users", "users", "User", "user"):
            for t in tables:
                if t == prefer:
                    table_to_try = t
                    break
            if table_to_try:
                break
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
        return None

    try:
        columns = [c["name"] for c in inspector.get_columns(table_to_try)]
    except Exception:
        columns = []

    refresh_col = next((c for c in ("refresh_token","refreshToken","refreshtoken","refresh_tokens") if c in columns), None)
    access_col = next((c for c in ("access_token","accessToken") if c in columns), None)
    expiry_col = next((c for c in ("expiry_date","expiryDate","expiry") if c in columns), None)
    email_col = USER_EMAIL_COL if USER_EMAIL_COL in columns else next((c for c in ("email","Email","user_email") if c in columns), None)
    id_col = USER_ID_COL if USER_ID_COL in columns else next((c for c in ("id","ID") if c in columns), None)

    if not refresh_col:
        return None

    with engine.connect() as conn:
        try:
            if GMAIL_USER_EMAIL and email_col:
                sql = text(f"SELECT {id_col or 'NULL'} as id, {email_col} as email, {refresh_col} as refresh_token, {access_col or 'NULL'} as access_token, {expiry_col or 'NULL'} as expiry_date FROM `{table_to_try}` WHERE {email_col} = :em LIMIT 1")
                r = conn.execute(sql, {"em": GMAIL_USER_EMAIL}).fetchone()
                rd = row_to_dict(r)
                if rd:
                    return rd
            sql = text(f"SELECT {id_col or 'NULL'} as id, {email_col or 'NULL'} as email, {refresh_col} as refresh_token, {access_col or 'NULL'} as access_token, {expiry_col or 'NULL'} as expiry_date FROM `{table_to_try}` WHERE {refresh_col} IS NOT NULL ORDER BY {id_col or refresh_col} DESC LIMIT 1")
            r = conn.execute(sql).fetchone()
            rd = row_to_dict(r)
            if rd:
                return rd
        except SQLAlchemyError as e:
            if DEBUG:
                print("SQL error checking user row:", e)
            return None
    return None

def find_latest_message_with_csv(service, user_id="me", subject=SEARCH_SUBJECT, from_addr=SEARCH_FROM):
    q = f'has:attachment subject:"{subject}"'
    if from_addr:
        q += f' from:{from_addr}'
    resp = service.users().messages().list(userId=user_id, q=q, maxResults=50).execute()
    msgs = resp.get("messages", [])
    if not msgs:
        return None, None
    best = None
    best_date = 0
    for m in msgs:
        msg = service.users().messages().get(userId=user_id, id=m["id"], format="metadata", metadataHeaders=[]).execute()
        internalDate = int(msg.get("internalDate", 0))
        if internalDate > best_date:
            best = m["id"]
            best_date = internalDate
    return best, best_date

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

def truncate_table(engine, table_name):
    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect.startswith("mysql") or dialect == "mariadb":
            conn.execute(text(f"TRUNCATE TABLE `{table_name}`"))
        elif dialect.startswith("postgresql"):
            conn.execute(text(f"TRUNCATE TABLE \"{table_name}\" RESTART IDENTITY CASCADE"))
        elif dialect == "sqlite":
            conn.execute(text(f"DELETE FROM \"{table_name}\""))
            conn.execute(text("VACUUM"))
        else:
            conn.execute(text(f"DELETE FROM {table_name}"))

def prune_old_rows_by_return_date(engine, table_name, return_date_col=RETURN_DATE_COL, keep_days=KEEP_DAYS):
    """
    Delete rows where return_date < (today - keep_days).
    Returns number of deleted rows (int).
    If the table doesn't contain the column, raises a ValueError.
    """
    # compute threshold date (in Kolkata local date)
    now_k = datetime.now().astimezone(KOLKATA_TZ)
    threshold_date = (now_k.date() - timedelta(days=keep_days))
    threshold_str = threshold_date.strftime("%Y-%m-%d")

    inspector = inspect(engine)
    try:
        cols = [c["name"] for c in inspector.get_columns(table_name)]
    except Exception as e:
        raise RuntimeError(f"Failed to inspect table {table_name}: {e}")

    # find column name case-sensitively as reported by inspector
    matched_col = None
    for c in cols:
        if c.lower() == return_date_col.lower():
            matched_col = c
            break

    if not matched_col:
        raise ValueError(f"Table '{table_name}' does not contain a column matching '{return_date_col}'.")

    dialect = engine.dialect.name
    # build SQL suitable per dialect (use CAST/DATE functions carefully)
    if dialect.startswith("mysql") or dialect == "mariadb":
        # Use STR_TO_DATE to parse 'd/m/yyyy'
        sql = text(f"DELETE FROM `{table_name}` WHERE STR_TO_DATE(`{matched_col}`, '%d/%m/%Y') < :threshold")
    elif dialect.startswith("postgresql"):
        # use to_date for postgres
        sql = text(f"DELETE FROM \"{table_name}\" WHERE to_date(\"{matched_col}\", 'DD/MM/YYYY') < :threshold")
    elif dialect == "sqlite":
        # sqlite: strftime or replace to format
        sql = text(f"DELETE FROM \"{table_name}\" WHERE date(strftime('%Y-%m-%d', replace(replace(\"{matched_col}\", '/', '-'), '-20', ' 20')) ) < :threshold")
    else:
        # generic: assume CAST works with format
        sql = text(f"DELETE FROM {table_name} WHERE CAST({matched_col} AS date) < :threshold")

    with engine.begin() as conn:
        res = conn.execute(sql, {"threshold": threshold_str})
        # rowcount may be -1 on some dialects; coerce to int if possible
        try:
            cnt = int(res.rowcount)
        except Exception:
            cnt = -1
    return cnt

def process_once(engine, force: bool = False):
    """
    Main processing routine. If force=True, import latest message even if it's not newer than meta.
    Returns (True, message) on success, (False, error_message) on failure or nothing-to-do.
    """
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        return False, "Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET in env"

    # find user refresh token
    user_row = find_user_row_with_refresh_token(engine)
    if not user_row:
        return False, "No user row with refresh_token found in DB"
    if DEBUG:
        print("User row:", user_row)

    if not user_row.get("refresh_token"):
        return False, "Found user row but refresh_token is NULL"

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
        return False, f"Failed to refresh credentials: {e}"

    service = build("gmail", "v1", credentials=creds, cache_discovery=False)
    try:
        latest_mid, latest_internal_ms = find_latest_message_with_csv(service)
    except Exception as e:
        return False, f"Failed to list/fetch matching messages: {e}"

    if not latest_mid:
        return False, "No matching message found (subject/from/has:attachment)"

    try:
        latest_dt_utc = datetime.fromtimestamp(latest_internal_ms / 1000.0, timezone.utc)
        latest_dt_k = latest_dt_utc.astimezone(KOLKATA_TZ)
    except Exception:
        latest_dt_k = None

    # read meta
    last_message_id, last_internal_date = read_meta(engine)
    if DEBUG:
        print("Meta:", last_message_id, last_internal_date)
        print("Latest message:", latest_mid, latest_internal_ms, latest_dt_k)

    # Determine target table name early (so we can check existence & force import if missing)
    if TABLE_NAME:
        table_name = TABLE_NAME
    else:
        subject_safe = sanitize_table_name(SEARCH_SUBJECT)
        dt_suffix = datetime.now(KOLKATA_TZ).strftime("%Y%m%d")
        table_name = f"{subject_safe}_{dt_suffix}"

    # Check if table exists; if missing, force import (even if latest isn't newer)
    try:
        inspector = inspect(engine)
        existing_tables = inspector.get_table_names()
    except Exception:
        existing_tables = []
    if table_name not in existing_tables:
        if DEBUG:
            print(f"Target table '{table_name}' missing, forcing import.")
        force = True

    # if not newer and not forced -> nothing to do
    if not force and last_internal_date and int(latest_internal_ms) <= int(last_internal_date):
        return False, "Latest message is not newer than last processed message. Nothing to do."

    # check allowed lag
    now_utc = datetime.now(timezone.utc)
    if latest_dt_k:
        delta_seconds = (now_utc - latest_dt_utc).total_seconds()
        if delta_seconds > ALLOWED_LAG_SECONDS and not force:
            return False, f"Latest matching email is older than allowed lag ({delta_seconds/60:.1f} min). Not processing."

    # find attachment
    try:
        found = find_csv_attachment_in_message(service, latest_mid)
    except Exception as e:
        return False, f"Failed to fetch message parts: {e}"

    if not found:
        return False, "No CSV attachment found in the selected message."

    filename, attachment_id = found
    try:
        raw = download_attachment(service, latest_mid, attachment_id)
    except Exception as e:
        return False, f"Failed to download attachment: {e}"
    if not raw:
        return False, "Downloaded attachment empty."

    try:
        text = raw.decode("utf-8", errors="replace")
        df = pd.read_csv(io.StringIO(text))
    except Exception as e:
        return False, f"Failed to parse CSV into DataFrame: {e}"

    # write to DB: prune old rows based on return_date then append, fallback to replace if needed
    try:
        if table_name in existing_tables:
            try:
                # Attempt to prune only the rows older than threshold (safe delete)
                deleted = prune_old_rows_by_return_date(engine, table_name, RETURN_DATE_COL, KEEP_DAYS)
                if DEBUG:
                    print(f"Pruned {deleted} rows from {table_name} (based on column '{RETURN_DATE_COL}', keep_days={KEEP_DAYS})")
                # Now append new rows
                df.to_sql(table_name, engine, if_exists="append", index=False)
            except ValueError as ve:
                # missing return_date column: do NOT blindly TRUNCATE
                # Log and append to avoid data loss; if caller really wants full truncate they can use force=True
                msg = f"Prune skipped: {ve}. Will append instead of truncating to avoid data loss."
                if DEBUG:
                    print(msg)
                # Optionally alert in production
                send_alert_email("NOUT warning: prune skipped", msg)
                df.to_sql(table_name, engine, if_exists="append", index=False)
            except Exception as e_pr:
                # Prune failed unexpectedly: fall back to truncation only if forced, else replace to avoid partial state
                if DEBUG:
                    print("Prune failed unexpectedly:", e_pr)
                # Try a safe fallback: attempt TRUNCATE, if that fails then replace
                try:
                    truncate_table(engine, table_name)
                    if DEBUG:
                        print("Truncated", table_name, "after prune failure fallback")
                    df.to_sql(table_name, engine, if_exists="append", index=False)
                except Exception as e_tr:
                    if DEBUG:
                        print("Truncate fallback failed, replacing instead:", e_tr)
                    df.to_sql(table_name, engine, if_exists="replace", index=False)
        else:
            # create table anew
            df.to_sql(table_name, engine, if_exists="replace", index=False)
    except Exception as e:
        return False, f"Failed to write DataFrame to DB: {e}"

    # update meta
    try:
        update_meta(engine, latest_mid, latest_internal_ms)
    except Exception as e:
        # final success but meta update failed — alert
        send_alert_email("NOUT warning: meta update failed", f"Import succeeded but meta update failed: {e}")
        return True, "Import succeeded but meta update failed"

    return True, f"Successfully wrote {len(df)} rows to {table_name}"

def seconds_until_next_window_start(now_k):
    """Compute seconds until next day's/ today's window start in Kolkata tz."""
    today_start = now_k.replace(hour=WINDOW_START[0], minute=WINDOW_START[1], second=0, microsecond=0)
    if now_k < today_start:
        delta = (today_start - now_k).total_seconds()
        return int(delta)
    tomorrow = (now_k + timedelta(days=1)).replace(hour=WINDOW_START[0], minute=WINDOW_START[1], second=0, microsecond=0)
    delta = (tomorrow - now_k).total_seconds()
    return int(delta)

def worker_loop():
    engine = None
    try:
        engine = make_engine()
    except Exception as e:
        msg = f"Failed to create DB engine: {e}"
        print(msg)
        send_alert_email("NOUT startup error: DB engine", msg)
        with status_lock:
            status.update(last_status="error", last_error=msg)
        return

    # ensure meta table exists
    try:
        ensure_meta_table(engine)
    except Exception as e:
        msg = f"Failed creating meta table: {e}"
        print(msg)
        send_alert_email("NOUT startup error: meta table", msg)
        with status_lock:
            status.update(last_status="error", last_error=msg)
        return

    # Startup prune
    if TABLE_NAME:
        table_name = TABLE_NAME
        try:
            inspector = inspect(engine)
            if table_name in inspector.get_table_names():
                deleted = prune_old_rows_by_return_date(engine, table_name)
                print(f"Startup prune: deleted {deleted} rows from {table_name}")
            else:
                print(f"Startup prune skipped: table {table_name} does not exist")
        except Exception as e:
            msg = f"Startup prune failed: {e}"
            print(msg)
            send_alert_email("NOUT startup error: prune", msg)

    # On startup, if target table missing -> force import even if meta says we're up-to-date
    try:
        inspector = inspect(engine)
        existing_tables = inspector.get_table_names()
        if TABLE_NAME:
            target_table = TABLE_NAME
        else:
            subject_safe = sanitize_table_name(SEARCH_SUBJECT)
            dt_suffix = datetime.now(KOLKATA_TZ).strftime("%Y%m%d")
            target_table = f"{subject_safe}_{dt_suffix}"

        startup_force = False
        if target_table not in existing_tables:
            startup_force = True
            if DEBUG:
                print("Startup: target table missing -> startup_force=True")

        ok, message = process_once(engine, force=startup_force)
        with status_lock:
            status["last_run"] = datetime.now().astimezone(KOLKATA_TZ).isoformat()
            status["last_status"] = "success" if ok else "no-op"
            status["last_error"] = None if ok else message
        if not ok and DEBUG:
            print("Startup check:", message)
        else:
            mid, internal = read_meta(engine)
            with status_lock:
                status["last_message_id"] = mid
                status["last_internal_date"] = internal
    except Exception as e:
        msg = f"Startup processing failed: {e}"
        print(msg)
        send_alert_email("NOUT startup error: initial processing", msg)
        with status_lock:
            status.update(last_status="error", last_error=msg)

    # main continuous loop
    while True:
        now_k = datetime.now(KOLKATA_TZ)
        start = now_k.replace(hour=WINDOW_START[0], minute=WINDOW_START[1], second=0, microsecond=0)
        end = now_k.replace(hour=WINDOW_END[0], minute=WINDOW_END[1], second=59, microsecond=0)

        if start <= now_k <= end:
            if DEBUG:
                print("In active window — polling for new email...")
            with status_lock:
                status["running"] = True
                status["last_status"] = "active"
                status["last_error"] = None
            try:
                # Within window: if target table missing, force import.
                try:
                    inspector = inspect(engine)
                    existing_tables = inspector.get_table_names()
                except Exception:
                    existing_tables = []
                if TABLE_NAME:
                    target_table = TABLE_NAME
                else:
                    subject_safe = sanitize_table_name(SEARCH_SUBJECT)
                    dt_suffix = datetime.now(KOLKATA_TZ).strftime("%Y%m%d")
                    target_table = f"{subject_safe}_{dt_suffix}"
                force_now = False
                if target_table not in existing_tables:
                    force_now = True
                    if DEBUG:
                        print("Window: target table missing -> forcing import now")

                ok, message = process_once(engine, force=force_now)
                with status_lock:
                    status["last_run"] = datetime.now().astimezone(KOLKATA_TZ).isoformat()
                    status["last_status"] = "success" if ok else "no-op"
                    status["last_error"] = None if ok else message
                if DEBUG:
                    print("process_once:", ok, message)
                if ok:
                    mid, internal = read_meta(engine)
                    with status_lock:
                        status["last_message_id"] = mid
                        status["last_internal_date"] = internal
            except Exception as e:
                msg = f"Processing error during window: {e}"
                print(msg)
                send_alert_email("NOUT processing error", msg)
                with status_lock:
                    status.update(last_status="error", last_error=str(e))
            time.sleep(POLL_INTERVAL)
        else:
            with status_lock:
                status["running"] = False
                status["last_status"] = "sleeping"
            secs = seconds_until_next_window_start(now_k)
            if DEBUG:
                print(f"Outside window. Sleeping for {secs} seconds until next start.")
            sleep_chunk = 30
            while secs > 0:
                time.sleep(min(sleep_chunk, secs))
                secs -= sleep_chunk
                now_k = datetime.now(KOLKATA_TZ)
                # re-evaluate (manual run-now can still trigger process_once directly)
                if start <= now_k <= end:
                    break

# Flask endpoints
@app.route("/", methods=["GET"])
def index():
    with status_lock:
        st = dict(status)
    now_k = datetime.now(KOLKATA_TZ)
    secs = seconds_until_next_window_start(now_k)
    next_start = (now_k + timedelta(seconds=secs)).isoformat()
    st["next_window_start"] = next_start
    return jsonify(st)

@app.route("/run-now", methods=["POST"])
def run_now():
    """
    POST JSON: {"force": true} to force import regardless of meta.
    """
    payload = {}
    try:
        payload = request.get_json(force=True) or {}
    except Exception:
        payload = {}
    force_flag = bool(payload.get("force", False))

    def trigger():
        engine = make_engine()
        ok, message = process_once(engine, force=force_flag)
        with status_lock:
            status["last_run"] = datetime.now().astimezone(KOLKATA_TZ).isoformat()
            status["last_status"] = "success" if ok else "no-op"
            status["last_error"] = None if ok else message
        if not ok:
            send_alert_email("NOUT manual run error", f"Manual run result: {message}")

    t = threading.Thread(target=trigger, daemon=True)
    t.start()
    return jsonify({"status": "triggered", "force": force_flag}), 202

def start_worker_thread():
    t = threading.Thread(target=worker_loop, daemon=True)
    t.start()
    return t

if __name__ == "__main__":
    # start background worker
    start_worker_thread()
    # run Flask on 8050
    app.run(host="0.0.0.0", port=STATUS_PORT)
