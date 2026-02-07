#!/usr/bin/env python3
import mysql.connector
from mysql.connector import Error
import re
import sys
import os

# --- CONFIGURATION ---
SQL_FILE = "studentdata.sql"      # The source SQL file
DB_CONFIG = {
    'host':           '192.168.8.10',
    'port':           3306,
    'user':           'root',
    'password':       '',
    'database':       'Infirmary',
    'connect_timeout': 10
}
TABLE_NAME = "employeestudentmaster"

def parse_sql_file(path):
    """
    Parses studentdata.sql to extract (EmployeeCode, DOB, BloodGroup).
    Assumes columns are: ..., Student Name, Photo, Validity, BloodGroup, ..., DOB, ...
    From sample: (id, RC Name, Batch, Student Name, Photo, Validity, BloodGroup, ..., DOB, ...)
    Indices observed (1-indexed based on column names list):
    1: id, 2: RC Name, 3: Batch, 4: Student Name, 5: Photo (EmployeeCode), 6: Validity, 7: BloodGroup, ..., 15: DOB
    Python 0-indexed: 4 -> EmployeeCode, 6 -> BloodGroup, 14 -> DOB
    """
    if not os.path.exists(path):
        raise FileNotFoundError(f"SQL file not found: {path}")

    print(f"Parsing '{path}'...")
    data_map = {}
    
    def split_csv_line(line):
        parts = []
        current = []
        in_quotes = False
        escaped = False
        for char in line:
            if char == "'" and not escaped:
                in_quotes = not in_quotes
                current.append(char)
            elif char == "," and not in_quotes:
                parts.append("".join(current).strip())
                current = []
            elif char == "\\":
                escaped = True
                current.append(char)
            else:
                current.append(char)
                escaped = False
        parts.append("".join(current).strip())
        return parts

    in_values = False
    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            
            if line.startswith("INSERT INTO `studentdata`"):
                in_values = True
                # Check if values part starts on the same line
                if "VALUES" in line:
                    line = line.split("VALUES", 1)[1].strip()
                else:
                    continue # Wait for next line

            if in_values:
                # If the line ends with ';' then it's the last line of the INSERT
                is_last = line.endswith(";")
                # Remove trailing ';' or ',' and trailing ')' and leading '('
                # Standard format: (val1, val2, ...),
                # Last line: (val1, val2, ...);
                content = line.rstrip(";,")
                if content.startswith("("):
                    # Each line might have one or more records like (r1), (r2)
                    records = re.split(r"\),\s*\(", content.strip("()"))
                    for record in records:
                        parts = split_csv_line(record)
                        if len(parts) >= 15:
                            emp_code = parts[4].strip("'").strip()
                            blood_group = parts[6].strip("'").strip()
                            dob = parts[14].strip("'").strip()
                            
                            if emp_code and emp_code != 'NULL':
                                data_map[emp_code] = {
                                    'DOB': None if dob == 'NULL' else dob,
                                    'BLOODGROUP': None if blood_group == 'NULL' else blood_group
                                }
                if is_last:
                    in_values = False
    
    # Print sample for verification
    if data_map:
        sample_key = list(data_map.keys())[0]
        print(f"Sample extraction: Code={sample_key}, Info={data_map[sample_key]}")

    return data_map

def update_infirmary_data(cursor, data_map):
    """
    Updates employeestudentmaster set DOB and BLOODGROUP where EmployeeCode matches.
    """
    sql = f"UPDATE `{TABLE_NAME}` SET `DOB` = %s, `BLOODGROUP` = %s WHERE `EmployeeCode` = %s"
    total_updated = 0
    total_total = len(data_map)

    print(f"Starting update of {total_total} records...")

    for i, (emp_code, info) in enumerate(data_map.items()):
        dob = info['DOB']
        bg = info['BLOODGROUP']

        try:
            cursor.execute(sql, (dob, bg, emp_code))
            count = cursor.rowcount
            total_updated += count
            if count > 0:
                print(f"[{i+1}/{total_total}] Updated Employee '{emp_code}': set DOB={dob}, BG={bg}")
            # else:
            #     print(f"[{i+1}/{total_total}] Employee '{emp_code}': not found or no change")
        except Error as e:
            print(f"Error updating Employee '{emp_code}': {e}")

    return total_updated

def main():
    # 1) Parse data
    try:
        data_map = parse_sql_file(SQL_FILE)
        print(f"Extracted {len(data_map)} student records from SQL file.")
    except Exception as e:
        print(f"Failed to parse SQL file: {e}")
        sys.exit(1)

    if not data_map:
        print("No data extracted. Exiting.")
        sys.exit(0)

    # 2) Connect & Update
    conn = cursor = None
    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        cursor = conn.cursor()
        print("Connected to MySQL (Infirmary database)")

        updated_rows = update_infirmary_data(cursor, data_map)
        conn.commit()
        print(f"\nDone. {updated_rows} total row(s) updated in `{TABLE_NAME}`.")

    except Error as err:
        print(f"MySQL error: {err}")
        sys.exit(2)

    finally:
        if cursor:
            cursor.close()
        if conn and conn.is_connected():
            conn.close()
            print("Connection closed")

if __name__ == "__main__":
    main()
