# ai_data_api.py - New Flask API for direct DB access (no auth)
"""
Direct Data API for STS Chatbot - Connects to MySQL DB and exposes endpoints for student data
No authentication required - for internal AI use only
"""
from flask import Flask, request, jsonify
from flask_cors import CORS
import mysql.connector
from mysql.connector import Error
import json
from datetime import datetime
import os
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
CORS(app)

# DB Config from env
DB_CONFIG = {
    'host': os.getenv('DB_HOST', 'localhost'),
    'port': int(os.getenv('DB_PORT', 3306)),
    'database': os.getenv('DB_NAME', 'studenttracking'),
    'user': os.getenv('DB_USER', 'root'),
    'password': os.getenv('DB_PASSWORD', ''),
    'autocommit': True
}

def get_db_connection():
    try:
        connection = mysql.connector.connect(**DB_CONFIG)
        return connection
    except Error as e:
        print(f"Error connecting to MySQL: {e}")
        return None

# Helper to execute query and fetch results
def execute_query(query, params=None):
    connection = get_db_connection()
    if not connection:
        return {"error": "Database connection failed"}
    try:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(query, params or [])
        results = cursor.fetchall()
        cursor.close()
        return results
    except Error as e:
        print(f"Query error: {e}")
        return {"error": str(e)}
    finally:
        if connection.is_connected():
            connection.close()

# Endpoints matching FUNCTION_TO_ENDPOINT

@app.route('/students/total-count', methods=['GET'])
def get_total_students():
    """Get total student count with optional filters"""
    try:
        search = request.args.get('search', '')
        batch = request.args.get('batch', '')
        gender = request.args.get('gender', '')
        inout = request.args.get('inout', '')
        from_date = request.args.get('fromDate', '')
        to_date = request.args.get('toDate', '')
        rc_name = request.args.get('rcName', '')
        no_of_days = request.args.get('noOfDays', '')

        where_clauses = []
        params = []

        if search:
            where_clauses.append(
                "(StudentName LIKE %s OR EmailID LIKE %s OR StudentCvueNo LIKE %s OR `RC Name` LIKE %s OR HousingBlock LIKE %s OR Status LIKE %s OR `IN-OUT` LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 7)

        if batch:
            batches = [b.strip() for b in batch.split(',') if b.strip()]
            if '' in batches:
                non_blanks = [b for b in batches if b]
                if non_blanks:
                    placeholders = ', '.join(['%s'] * len(non_blanks))
                    where_clauses.append(f"(Batch IN ({placeholders}) OR Batch IS NULL OR Batch = '')")
                    params.extend(non_blanks)
                else:
                    where_clauses.append("Batch IS NULL OR Batch = ''")
            else:
                placeholders = ', '.join(['%s'] * len(batches))
                where_clauses.append(f"Batch IN ({placeholders})")
                params.extend(batches)

        if gender:
            genders = [g.strip() for g in gender.split(',') if g.strip()]
            if '' in genders:
                non_blanks = [g for g in genders if g]
                if non_blanks:
                    placeholders = ', '.join(['%s'] * len(non_blanks))
                    where_clauses.append(f"(Gender IN ({placeholders}) OR Gender IS NULL OR Gender = '')")
                    params.extend(non_blanks)
                else:
                    where_clauses.append("Gender IS NULL OR Gender = ''")
            else:
                placeholders = ', '.join(['%s'] * len(genders))
                where_clauses.append(f"Gender IN ({placeholders})")
                params.extend(genders)

        if inout:
            where_clauses.append("`IN-OUT` = %s")
            params.append(inout)

        if from_date or to_date:
            date_conditions = []
            if from_date:
                date_conditions.append("LastPunchDate >= %s")
                params.append(f"{from_date} 00:00:00")
            if to_date:
                date_conditions.append("LastPunchDate <= %s")
                params.append(f"{to_date} 23:59:59")
            where_clauses.append(" AND ".join(date_conditions))

        if rc_name:
            rc_names = [r.strip() for r in rc_name.split(',') if r.strip()]
            if '' in rc_names:
                non_blanks = [r for r in rc_names if r]
                if non_blanks:
                    placeholders = ', '.join(['%s'] * len(non_blanks))
                    where_clauses.append(f"(`RC Name` IN ({placeholders}) OR `RC Name` IS NULL OR `RC Name` = '')")
                    params.extend(non_blanks)
                else:
                    where_clauses.append("`RC Name` IS NULL OR `RC Name` = ''")
            else:
                placeholders = ', '.join(['%s'] * len(rc_names))
                where_clauses.append(f"`RC Name` IN ({placeholders})")
                params.extend(rc_names)

        if no_of_days:
            if no_of_days in ['1', '2', '3']:
                where_clauses.append("NoOfDays = %s")
                params.append(float(no_of_days))
            elif no_of_days == '>3':
                where_clauses.append("NoOfDays > %s")
                params.append(3.0)

        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"SELECT COUNT(*) as total FROM studentdata{where_str}"
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        total = results[0]['total'] if results else 0
        return jsonify({"total": total})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/gender-batch-count', methods=['GET'])
def get_gender_batch_count():
    """Get student counts grouped by gender and batch"""
    try:
        query = """
        SELECT Batch, Gender, COUNT(Gender) AS count
        FROM studentdata
        WHERE Batch IS NOT NULL AND Gender IS NOT NULL
        GROUP BY Batch, Gender
        ORDER BY Batch ASC
        """
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500

        batches = list(set(r['Batch'] for r in results))
        data = []
        grand_total = {"female": 0, "male": 0, "total": 0}

        for batch in batches:
            female = next((r['count'] for r in results if r['Batch'] == batch and r['Gender'] == 'Female'), 0)
            male = next((r['count'] for r in results if r['Batch'] == batch and r['Gender'] == 'Male'), 0)
            total = female + male
            data.append({"batch": batch, "female": female, "male": male, "total": total})
            grand_total["female"] += female
            grand_total["male"] += male
            grand_total["total"] += total

        return jsonify({"data": data, "grandTotal": grand_total})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/city-count', methods=['GET'])
def get_city_count():
    """Get student counts grouped by city (HomeTown)"""
    try:
        page = int(request.args.get('page', 1))
        limit = int(request.args.get('limit', 100))
        offset = (page - 1) * limit

        query = """
        SELECT HomeTown, COUNT(HomeTown) AS count
        FROM studentdata
        WHERE HomeTown IS NOT NULL
        GROUP BY HomeTown
        ORDER BY count DESC
        LIMIT %s OFFSET %s
        """
        results = execute_query(query, [limit, offset])
        if "error" in results:
            return jsonify(results), 500

        formatted = [{"homeTown": r['HomeTown'] or "Unknown", "count": r['count']} for r in results]
        return jsonify(formatted)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/city-highest-count', methods=['GET'])
def get_city_with_highest_count():
    """Get the city with the highest student count"""
    try:
        query = """
        SELECT HomeTown, COUNT(HomeTown) AS count
        FROM studentdata
        WHERE HomeTown IS NOT NULL
        GROUP BY HomeTown
        ORDER BY count DESC
        LIMIT 1
        """
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500

        if results:
            city = results[0]
            return jsonify({"homeTown": city['HomeTown'] or "Unknown", "count": city['count']})
        return jsonify({"homeTown": "None", "count": 0})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/rc-count', methods=['GET'])
def get_rc_count():
    """Get student counts grouped by RC"""
    try:
        page = int(request.args.get('page', 1))
        limit = int(request.args.get('limit', 100))
        offset = (page - 1) * limit

        query = """
        SELECT `RC Name` AS RCName, COUNT(`RC Name`) AS count
        FROM studentdata
        WHERE `RC Name` IS NOT NULL
        GROUP BY `RC Name`
        ORDER BY count DESC
        LIMIT %s OFFSET %s
        """
        results = execute_query(query, [limit, offset])
        if "error" in results:
            return jsonify(results), 500

        formatted = [{"rcName": r['RCName'] or 'Unknown', "count": r['count']} for r in results]
        return jsonify(formatted)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/rc-filled-count', methods=['GET'])
def get_rc_filled_count():
    """Get filled RC counts"""
    try:
        query = "SELECT COUNT(*) AS count FROM studentdata WHERE `RC Name` IS NOT NULL"
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500

        total = results[0]['count'] if results else 0
        return jsonify({"total": total})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/inout-count', methods=['GET'])
def get_in_out_count():
    """Get overall in/out punch counts"""
    try:
        query = """
        SELECT `IN-OUT` AS in_out, COUNT(`IN-OUT`) AS count
        FROM studentdata
        WHERE `IN-OUT` IS NOT NULL
        GROUP BY `IN-OUT`
        """
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500

        status_counts = {"IN": 0, "OUT": 0, "NO PUNCH": 0}
        for r in results:
            if r['in_out'] in status_counts:
                status_counts[r['in_out']] = r['count']

        formatted = [{"inOut": k, "count": v} for k, v in status_counts.items()]
        return jsonify(formatted)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/inout-batch-count', methods=['GET'])
def get_in_out_batch_count():
    """Get in/out punch counts by batch"""
    try:
        query = """
        SELECT Batch, `IN-OUT` AS in_out, COUNT(`IN-OUT`) AS count
        FROM studentdata
        WHERE Batch IS NOT NULL AND `IN-OUT` IS NOT NULL
        GROUP BY Batch, `IN-OUT`
        ORDER BY Batch ASC
        """
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500

        batches = list(set(r['Batch'] for r in results))
        data = []
        grand_total = {"in": 0, "out": 0, "noPunch": 0, "total": 0}

        for batch in batches:
            in_count = next((r['count'] for r in results if r['Batch'] == batch and r['in_out'] == 'IN'), 0)
            out_count = next((r['count'] for r in results if r['Batch'] == batch and r['in_out'] == 'OUT'), 0)
            no_punch_count = next((r['count'] for r in results if r['Batch'] == batch and r['in_out'] == 'NO PUNCH'), 0)
            total = in_count + out_count + no_punch_count
            data.append({"batch": batch, "in": in_count, "out": out_count, "noPunch": no_punch_count, "total": total})
            grand_total["in"] += in_count
            grand_total["out"] += out_count
            grand_total["noPunch"] += no_punch_count
            grand_total["total"] += total

        return jsonify({"data": data, "grandTotal": grand_total})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/batches', methods=['GET'])
def get_batches():
    """Get list of all batches"""
    try:
        query = "SELECT DISTINCT Batch FROM studentdata WHERE Batch IS NOT NULL ORDER BY Batch ASC"
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500
        return jsonify([r['Batch'] for r in results])
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/rc-names', methods=['GET'])
def get_rc_names():
    """Get list of all RC names"""
    try:
        query = "SELECT DISTINCT `RC Name` AS RCName FROM studentdata WHERE `RC Name` IS NOT NULL ORDER BY `RC Name` ASC"
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500
        return jsonify([r['RCName'] for r in results])
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/parents-info', methods=['GET'])
def get_parents_info():
    """Get aggregated parents information"""
    try:
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        rc_name = request.args.get('rcName', '')
        limit = 100
        offset = (page - 1) * limit

        where_clauses = []
        params = []

        if search:
            where_clauses.append(
                "(StudentName LIKE %s OR EmailID LIKE %s OR StudentCvueNo LIKE %s OR FatherName LIKE %s OR MotherName LIKE %s OR `RC Name` LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 6)

        if rc_name:
            where_clauses.append("`RC Name` = %s")
            params.append(rc_name)

        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"""
        SELECT id, StudentName, EmailID, StudentCvueNo, FatherName, FatherEmailID, FatherMobileNo,
               MotherName, MotherEmailID, MotherMobileNo, `RC Name`
        FROM studentdata{where_str}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        return jsonify(results)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/student-info', methods=['GET'])
def get_student_info():
    """Get student information (aggregated or filtered)"""
    try:
        # Handle unique values
        if request.args.get('unique'):
            column = request.args.get('column')
            filter_val = request.args.get('filter', '')
            column_map = {'gender': 'Gender', 'batch': 'Batch', 'rcName': 'RC Name'}
            db_field = column_map.get(column)
            if not db_field:
                return jsonify({"error": "Invalid column"}), 400
            where_str = f" WHERE `{db_field}` LIKE %s" if filter_val else ""
            query = f"SELECT DISTINCT `{db_field}` as value FROM studentdata{where_str} ORDER BY `{db_field}` ASC"
            params = [f"%{filter_val}%"] if filter_val else []
            results = execute_query(query, params)
            if "error" in results:
                return jsonify(results), 500
            vals = sorted([r['value'] for r in results if r['value'] and r['value'] != ''])
            return jsonify(vals)

        # Main query
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        batch = request.args.get('batch', '')
        gender = request.args.get('gender', '')
        rc_name = request.args.get('rcName', '')
        sort_field = request.args.get('sortField', 'id')
        sort_dir = request.args.get('sortDir', 'ASC')
        limit = 100
        offset = (page - 1) * limit

        where_clauses = []
        params = []

        if search:
            where_clauses.append(
                "(StudentName LIKE %s OR EmailID LIKE %s OR Batch LIKE %s OR Gender LIKE %s OR HomeTown LIKE %s OR House LIKE %s OR StudentCvueNo LIKE %s OR `RC Name` LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 8)

        # Similar logic for batch, gender, rc_name as in total-count
        if batch:
            batches = [b.strip() for b in batch.split(',') if b.strip()]
            if '' in batches:
                non_blanks = [b for b in batches if b]
                if non_blanks:
                    placeholders = ', '.join(['%s'] * len(non_blanks))
                    where_clauses.append(f"(Batch IN ({placeholders}) OR Batch IS NULL OR Batch = '')")
                    params.extend(non_blanks)
                else:
                    where_clauses.append("Batch IS NULL OR Batch = ''")
            else:
                placeholders = ', '.join(['%s'] * len(batches))
                where_clauses.append(f"Batch IN ({placeholders})")
                params.extend(batches)

        if gender:
            genders = [g.strip() for g in gender.split(',') if g.strip()]
            if '' in genders:
                non_blanks = [g for g in genders if g]
                if non_blanks:
                    placeholders = ', '.join(['%s'] * len(non_blanks))
                    where_clauses.append(f"(Gender IN ({placeholders}) OR Gender IS NULL OR Gender = '')")
                    params.extend(non_blanks)
                else:
                    where_clauses.append("Gender IS NULL OR Gender = ''")
            else:
                placeholders = ', '.join(['%s'] * len(genders))
                where_clauses.append(f"Gender IN ({placeholders})")
                params.extend(genders)

        if rc_name:
            rc_names = [r.strip() for r in rc_name.split(',') if r.strip()]
            if '' in rc_names:
                non_blanks = [r for r in rc_names if r]
                if non_blanks:
                    placeholders = ', '.join(['%s'] * len(non_blanks))
                    where_clauses.append(f"(`RC Name` IN ({placeholders}) OR `RC Name` IS NULL OR `RC Name` = '')")
                    params.extend(non_blanks)
                else:
                    where_clauses.append("`RC Name` IS NULL OR `RC Name` = ''")
            else:
                placeholders = ', '.join(['%s'] * len(rc_names))
                where_clauses.append(f"`RC Name` IN ({placeholders})")
                params.extend(rc_names)

        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"""
        SELECT id, StudentName, EmailID, Batch, Gender, DOB, ContactNo, HomeTown, House, Photo, StudentCvueNo,
               FatherName, FatherEmailID, FatherMobileNo, MotherName, MotherEmailID, MotherMobileNo, BloodGroup, `RC Name`
        FROM studentdata{where_str}
        ORDER BY {sort_field} {sort_dir}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        return jsonify(results)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/housing-details', methods=['GET'])
def get_housing_details():
    """Get housing details"""
    try:
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        rc_name = request.args.get('rcName', '')
        inout = request.args.get('inout', '')
        no_of_days = request.args.get('noOfDays', '')
        limit = 100
        offset = (page - 1) * limit

        where_clauses = []
        params = []

        if search:
            where_clauses.append(
                "(StudentName LIKE %s OR EmailID LIKE %s OR StudentCvueNo LIKE %s OR `RC Name` LIKE %s OR HousingBlock LIKE %s OR HouseCategory LIKE %s OR `IN-OUT` LIKE %s OR House LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 8)

        if rc_name:
            where_clauses.append("`RC Name` = %s")
            params.append(rc_name)

        if inout:
            where_clauses.append("`IN-OUT` = %s")
            params.append(inout)

        if no_of_days:
            if no_of_days in ['1', '2', '3']:
                where_clauses.append("NoOfDays = %s")
                params.append(float(no_of_days))
            elif no_of_days == '>3':
                where_clauses.append("NoOfDays > %s")
                params.append(3.0)

        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"""
        SELECT id, StudentName, EmailID, StudentCvueNo, `RC Name`, House, HousingBlock, HouseCategory, NoOfDays, `IN-OUT`
        FROM studentdata{where_str}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        return jsonify(results)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/tracking-info', methods=['GET'])
def get_tracking_info():
    """Get general tracking information"""
    try:
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        inout = request.args.get('inout', '')
        rc_name = request.args.get('rcName', '')
        limit = 100
        offset = (page - 1) * limit

        where_clauses = []
        params = []

        if search:
            where_clauses.append(
                "(StudentName LIKE %s OR StudentCvueNo LIKE %s OR EmailID LIKE %s OR `IN-OUT` LIKE %s OR DeviceName LIKE %s OR `RC Name` LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 6)

        if inout:
            where_clauses.append("`IN-OUT` = %s")
            params.append(inout)

        if rc_name:
            where_clauses.append("`RC Name` = %s")
            params.append(rc_name)

        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"""
        SELECT id, StudentName, StudentCvueNo, EmailID, `IN-OUT`, NoOfDays, DeviceName, LastPunchDate, DeviceId, `RC Name`
        FROM studentdata{where_str}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        return jsonify(results)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/tracking-by-date', methods=['GET'])
def get_tracking_by_last_punch_date():
    """Get tracking info filtered by last punch date"""
    date = request.args.get('date')
    if not date:
        return jsonify({"error": "Date is required"}), 400
    try:
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        inout = request.args.get('inout', '')
        limit = 100
        offset = (page - 1) * limit

        where_clauses = []
        params = []

        if search:
            where_clauses.append(
                "(StudentName LIKE %s OR StudentCvueNo LIKE %s OR EmailID LIKE %s OR `IN-OUT` LIKE %s OR DeviceName LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 5)

        if inout:
            where_clauses.append("`IN-OUT` = %s")
            params.append(inout)

        where_clauses.append("DATE(LastPunchDate) = %s")
        params.append(date)

        where_str = " WHERE " + " AND ".join(where_clauses)
        query = f"""
        SELECT id, StudentName, StudentCvueNo, EmailID, `IN-OUT`, NoOfDays, DeviceName, LastPunchDate, DeviceId
        FROM studentdata{where_str}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        return jsonify(results)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/students/<cvue>', methods=['GET'])
def get_student_by_cvue(cvue):
    """Get full profile by CVUE ID"""
    try:
        query = """
        SELECT * FROM studentdata WHERE StudentCvueNo = %s
        """
        results = execute_query(query, [cvue])
        if "error" in results:
            return jsonify(results), 500
        if results:
            return jsonify(results[0])
        return jsonify({"error": "Student not found"}), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# Placeholder for nightout logs (not in provided controller - implement if needed)
@app.route('/nightout/logs', methods=['GET'])
def get_nightout_logs():
    """Placeholder for nightout logs"""
    cvue = request.args.get('cvue', '')
    start_date = request.args.get('startDate', '')
    end_date = request.args.get('endDate', '')
    # Implement SQL query for nightout table if exists
    return jsonify({"error": "Nightout logs not implemented in this API"}), 501

@app.route('/health', methods=['GET'])
def health():
    return jsonify({"status": "healthy"})

if __name__ == "__main__":
    print("Starting AI Data API Server on port 5002...")
    app.run(host='127.0.0.1', port=5002, debug=False)