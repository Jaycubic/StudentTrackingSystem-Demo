#!/usr/bin/env python3
"""
inspect_essl_views.py

Inspect schema and sample rows from ESSL views:
  - SportsAtt_DeviceLog1Part1
  - SportsAtt_DeviceLog1Part2

Behaviour:
  - Prints column metadata (name, type, max length, nullable, ordinal)
  - Prints row count
  - Prints a small sample of rows (masking likely sensitive columns by default)
  - Optionally export schema and sample to CSV files

Usage:
  - Edit MSSQL_URL to match your environment if needed.
  - Run: python inspect_essl_views.py
"""

import pandas as pd
import sqlalchemy
from sqlalchemy import text
import re
import os
from datetime import datetime

# ------------------ Configuration ------------------
# Use the same MSSQL connection from your script.
MSSQL_URL = (
    "mssql+pyodbc://essl:essl@192.168.3.22:1433/etimetracklite1?"
    "driver=ODBC+Driver+18+for+SQL+Server&TrustServerCertificate=yes"
)

VIEWS = ["SportsAtt_DeviceLog1Part1", "SportsAtt_DeviceLog1Part2"]

# How many sample rows to fetch for preview
SAMPLE_SIZE = 10

# If True, show full values even for detected 'password-like' columns.
# Use with caution — this will print potentially sensitive values.
SHOW_SENSITIVE = False

# Where to save CSV exports (set to None to disable)
EXPORT_DIR = "./essl_view_inspect_exports"  # set to None to disable file exports

# Password-like column name patterns (case-insensitive). If a column name matches any of these,
# values will be masked in the preview unless SHOW_SENSITIVE = True.
PASSWORD_PATTERNS = [r"pass", r"pwd", r"password", r"secret", r"pin", r"hash"]

# ---------------------------------------------------

def is_password_like(colname):
    name = colname.lower()
    return any(re.search(p, name) for p in PASSWORD_PATTERNS)

def mask_value(val):
    if pd.isna(val):
        return None
    s = str(val)
    if len(s) <= 4:
        return "****"
    return s[0] + "*"*(min(len(s)-2, 6)) + s[-1]

def ensure_export_dir():
    if EXPORT_DIR is None:
        return False
    os.makedirs(EXPORT_DIR, exist_ok=True)
    return True

def get_view_schema(engine, view_name):
    """
    Retrieve schema details for a view in SQL Server using INFORMATION_SCHEMA and sys types.
    Returns DataFrame with columns: ordinal, column_name, data_type, max_length, is_nullable
    """
    # Use INFORMATION_SCHEMA.COLUMNS which is portable
    qry = text("""
    SELECT
      ORDINAL_POSITION AS ordinal,
      COLUMN_NAME AS column_name,
      DATA_TYPE AS data_type,
      CHARACTER_MAXIMUM_LENGTH AS max_length,
      IS_NULLABLE AS is_nullable
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = :view_name
    ORDER BY ORDINAL_POSITION
    """)
    df = pd.read_sql_query(qry, engine, params={"view_name": view_name})
    return df

def get_row_count(engine, view_name):
    qry = text(f"SELECT COUNT(1) AS cnt FROM [{view_name}]")
    df = pd.read_sql_query(qry, engine)
    return int(df.iloc[0, 0]) if not df.empty else 0

def get_sample_rows(engine, view_name, n=SAMPLE_SIZE):
    # Use TOP n to limit rows
    qry = text(f"SELECT TOP (:n) * FROM [{view_name}]")
    df = pd.read_sql_query(qry, engine, params={"n": n})
    return df

def inspect_view(engine, view_name, export=False):
    print("="*80)
    print(f"Inspecting view: {view_name}")
    started = datetime.now()

    try:
        schema_df = get_view_schema(engine, view_name)
    except Exception as e:
        print(f"  Error fetching schema for {view_name}: {e}")
        return

    if schema_df.empty:
        print(f"  No columns found for view '{view_name}'. Confirm the view exists and the name is correct.")
        return

    # Print schema
    print("\n  Columns (ordinal, name, type, max_length, nullable):")
    for _, r in schema_df.iterrows():
        print(f"    {int(r['ordinal']):02d}  {r['column_name']}  {r['data_type']}  max_len={r['max_length']}  nullable={r['is_nullable']}")

    # Row count
    try:
        cnt = get_row_count(engine, view_name)
        print(f"\n  Row count: {cnt}")
    except Exception as e:
        print(f"\n  Could not determine row count: {e}")
        cnt = None

    # Sample rows
    try:
        sample_df = get_sample_rows(engine, view_name, SAMPLE_SIZE)
        # Mask password-like columns by default
        pwd_cols = [c for c in sample_df.columns if is_password_like(c)]
        if pwd_cols:
            print(f"\n  Detected password-like columns (will be masked unless SHOW_SENSITIVE=True): {pwd_cols}")
        else:
            print("\n  No obvious password-like columns detected by name patterns.")

        display_df = sample_df.copy()
        if not SHOW_SENSITIVE and pwd_cols:
            for c in pwd_cols:
                if c in display_df.columns:
                    display_df[c] = display_df[c].apply(mask_value)

        if display_df.empty:
            print("\n  Sample: (view returned no rows)")
        else:
            # Print a small formatted table
            print(f"\n  Sample (first {len(display_df)} rows):")
            # Use pandas to_string for neat column width control
            print(display_df.to_string(index=False, max_colwidth=40))
    except Exception as e:
        print(f"\n  Could not fetch sample rows: {e}")

    # Optionally export schema and sample to CSV
    if export and ensure_export_dir():
        try:
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
            schema_file = os.path.join(EXPORT_DIR, f"{view_name}_schema_{timestamp}.csv")
            schema_df.to_csv(schema_file, index=False)
            print(f"\n  Exported schema to: {schema_file}")
        except Exception as e:
            print(f"\n  Failed to export schema CSV: {e}")

        try:
            sample_file = os.path.join(EXPORT_DIR, f"{view_name}_sample_{timestamp}.csv")
            # Export raw sample (not masked) unless SHOW_SENSITIVE=False, in which case we export masked version
            to_export_df = sample_df if SHOW_SENSITIVE else display_df
            to_export_df.to_csv(sample_file, index=False)
            print(f"  Exported sample to: {sample_file}")
        except Exception as e:
            print(f"  Failed to export sample CSV: {e}")

    duration = datetime.now() - started
    print(f"\n  Completed inspection of {view_name} in {duration.total_seconds():.2f}s")
    print("="*80 + "\n")

def main():
    print("Starting ESSL view inspector...\n")
    try:
        mssql_engine = sqlalchemy.create_engine(MSSQL_URL, fast_executemany=True)
    except Exception as e:
        print(f"Could not create MSSQL engine: {e}")
        return

    try:
        with mssql_engine.connect() as conn:
            for v in VIEWS:
                inspect_view(conn, v, export=(EXPORT_DIR is not None))
    except Exception as e:
        print(f"Connection/query error: {e}")
    finally:
        try:
            mssql_engine.dispose()
        except Exception:
            pass

    print("Done.")

if __name__ == "__main__":
    main()
