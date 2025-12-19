# ai_data_api.py - New Flask API for direct DB access (no auth)
"""
Direct Data API for STS Chatbot - Connects to MySQL DB and exposes endpoints for student data
No authentication required - for internal AI use only
Integrated Redis caching, NightoutLogs with email status, EmployeeStudentMaster from Infirmary DB
Robust queries for real-time student details by CVUE, name, or filters
Enhanced summarization for large responses: limits to 5 records + summary stats for chatbot use
"""
from flask import Flask, request, jsonify
from flask_cors import CORS
import mysql.connector
from mysql.connector import Error
import json
from datetime import datetime
import os
from dotenv import load_dotenv
import redis # Requires: pip install redis
load_dotenv()
app = Flask(__name__)
CORS(app)
# Main DB Config from env (studenttracking)
DB_CONFIG = {
    'host': os.getenv('DB_HOST', 'localhost'),
    'port': int(os.getenv('DB_PORT', 3306)),
    'database': os.getenv('DB_NAME', 'studenttracking'),
    'user': os.getenv('DB_USER', 'root'),
    'password': os.getenv('DB_PASSWORD', ''),
    'autocommit': True
}
# Infirmary DB Config from env
INFIRMARY_CONFIG = {
    'host': os.getenv('DB_HOST', 'localhost'),
    'port': int(os.getenv('DB_PORT', 3306)),
    'database': os.getenv('DB_NAME_INFIRMARY', 'Infirmary'),
    'user': os.getenv('DB_USER', 'root'),
    'password': os.getenv('DB_PASSWORD', ''),
    'autocommit': True
}
# Redis Config
REDIS_HOST = os.getenv('REDIS_HOST', '127.0.0.1')
REDIS_PORT = int(os.getenv('REDIS_PORT', 6379))
REDIS_PASSWORD = os.getenv('REDIS_PASSWORD', None)
redis_client = redis.Redis(host=REDIS_HOST, port=REDIS_PORT, password=REDIS_PASSWORD, db=0, decode_responses=True)
def get_db_connection():
    try:
        connection = mysql.connector.connect(**DB_CONFIG)
        return connection
    except Error as e:
        print(f"Error connecting to MySQL (studenttracking): {e}")
        return None
def get_infirmary_connection():
    try:
        connection = mysql.connector.connect(**INFIRMARY_CONFIG)
        return connection
    except Error as e:
        print(f"Error connecting to MySQL (Infirmary): {e}")
        return None
# Helper to execute query and fetch results (main DB)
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
        print(f"Query error (studenttracking): {e}")
        return {"error": str(e)}
    finally:
        if connection.is_connected():
            connection.close()
# Helper for Infirmary DB
def execute_infirmary_query(query, params=None):
    connection = get_infirmary_connection()
    if not connection:
        return {"error": "Infirmary database connection failed"}
    try:
        cursor = connection.cursor(dictionary=True)
        cursor.execute(query, params or [])
        results = cursor.fetchall()
        cursor.close()
        return results
    except Error as e:
        print(f"Query error (Infirmary): {e}")
        return {"error": str(e)}
    finally:
        if connection.is_connected():
            connection.close()
# Cache helper
def get_cache(key):
    try:
        data = redis_client.get(key)
        return json.loads(data) if data else None
    except Exception as e:
        print(f"Redis get error: {e}")
        return None
def set_cache(key, data, ttl=600):
    try:
        redis_client.setex(key, ttl, json.dumps(data))
    except Exception as e:
        print(f"Redis set error: {e}")
# Summarization helper for large lists (used in endpoints)
def summarize_large_list(results, max_items=5, summary_type="default"):
    """
    Summarizes large result lists to prevent token overflow in chatbot.
    Returns: dict with 'summary' stats and 'data' limited to max_items.
    """
    if not isinstance(results, list) or len(results) <= max_items:
        return {"summary": {"total_records": len(results)}, "data": results}
    
    # Limit data to top N
    limited_data = results[:max_items]
    
    # Generate summary based on type
    summary = {
        "total_records": len(results),
        "note": f"Large dataset ({len(results)} records total). Showing top {max_items} for quick overview. For full details, visit the relevant menu in the STS dashboard (e.g., Student Info, Housing Details, Tracking Info, or Nightout Logs)."
    }
    
    if summary_type == "nightout":
        # Specific summary for nightout logs
        success_count = sum(1 for r in results if r.get('emailSuccess') == 1)
        failed_count = sum(1 for r in results if r.get('emailSuccess') == 0)
        not_sent = len(results) - success_count - failed_count
        summary.update({
            "email_stats": {
                "success": success_count,
                "failed": failed_count,
                "not_sent": not_sent
            },
            "recent_trend": "Recent nightouts show high email delivery success. Check full logs for patterns."
        })
    elif summary_type == "students":
        # General student summary
        genders = {}
        batches = {}
        for r in results:
            gender = r.get('Gender', 'Unknown')
            batch = r.get('Batch', 'Unknown')
            genders[gender] = genders.get(gender, 0) + 1
            batches[batch] = batches.get(batch, 0) + 1
        summary.update({
            "gender_breakdown": genders,
            "batch_breakdown": dict(sorted(batches.items(), key=lambda x: x[1], reverse=True)[:3]),  # Top 3 batches
            "suggestion": "For deeper analysis, navigate to Student Info or Demographics menu."
        })
    
    return {"summary": summary, "data": limited_data}
# Endpoints matching FUNCTION_TO_ENDPOINT with Redis caching
@app.route('/students/total-count', methods=['GET'])
def get_total_students():
    """Get total student count with optional filters - cached"""
    try:
        search = request.args.get('search', '')
        batch = request.args.get('batch', '')
        gender = request.args.get('gender', '')
        inout = request.args.get('inout', '')
        from_date = request.args.get('fromDate', '')
        to_date = request.args.get('toDate', '')
        rc_name = request.args.get('rcName', '')
        no_of_days = request.args.get('noOfDays', '')
        cached_key = f"totalStudentCount:search:{search}:batch:{batch}:gender:{gender}:inout:{inout}:from:{from_date}:to:{to_date}:rcName:{rc_name}:noOfDays:{no_of_days}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] total-count")
            return jsonify(cached_data)
        where_clauses = []
        params = []
        if search:
            where_clauses.append(
                "(`Student Name` LIKE %s OR `Email ID` LIKE %s OR `Student Cvue No.` LIKE %s OR `RC Name` LIKE %s OR `Housing Block` LIKE %s OR Status LIKE %s OR `IN-OUT` LIKE %s)"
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
                date_conditions.append("`Last Punch Date` >= %s")
                params.append(f"{from_date} 00:00:00")
            if to_date:
                date_conditions.append("`Last Punch Date` <= %s")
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
                where_clauses.append("`No.of Days` = %s")
                params.append(float(no_of_days))
            elif no_of_days == '>3':
                where_clauses.append("`No.of Days` > %s")
                params.append(3.0)
        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"SELECT COUNT(*) as total FROM studentdata{where_str}"
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        total = results[0]['total'] if results else 0
        response_data = {"total": total}
        set_cache(cached_key, response_data)
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/gender-batch-count', methods=['GET'])
def get_gender_batch_count():
    """Get student counts grouped by gender and batch - cached"""
    try:
        cached_key = 'genderBatchCount'
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] gender-batch-count")
            return jsonify(cached_data)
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
        response_data = {"data": data, "grandTotal": grand_total}
        set_cache(cached_key, response_data)
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/city-count', methods=['GET'])
def get_city_count():
    """Get student counts grouped by city (HomeTown) with pagination - cached per page"""
    try:
        page = int(request.args.get('page', 1))
        limit = min(int(request.args.get('limit', 100)), 20)  # Cap limit at 20 for chatbot
        offset = (page - 1) * limit
        cached_key = f"cityCount:page:{page}:limit:{limit}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] city-count page {page}")
            return jsonify(cached_data)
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
        # Summarize if large (though counts are small)
        summarized = summarize_large_list(formatted, max_items=5, summary_type="students")
        set_cache(cached_key, summarized)
        return jsonify(summarized)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/city-highest-count', methods=['GET'])
def get_city_with_highest_count():
    """Get the city with the highest student count - cached"""
    try:
        cached_key = 'cityWithHighestCount'
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] city-highest-count")
            return jsonify(cached_data)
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
            response_data = {"homeTown": city['HomeTown'] or "Unknown", "count": city['count']}
        else:
            response_data = {"homeTown": "None", "count": 0}
        set_cache(cached_key, response_data)
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/rc-count', methods=['GET'])
def get_rc_count():
    """Get student counts grouped by RC with pagination - cached per page"""
    try:
        page = int(request.args.get('page', 1))
        limit = min(int(request.args.get('limit', 100)), 20)  # Cap for chatbot
        offset = (page - 1) * limit
        cached_key = f"rcCount:page:{page}:limit:{limit}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] rc-count page {page}")
            return jsonify(cached_data)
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
        summarized = summarize_large_list(formatted, max_items=5, summary_type="students")
        set_cache(cached_key, summarized)
        return jsonify(summarized)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/rc-filled-count', methods=['GET'])
def get_rc_filled_count():
    """Get filled RC counts - cached"""
    try:
        cached_key = 'rcFilledCount'
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] rc-filled-count")
            return jsonify(cached_data)
        query = "SELECT COUNT(*) AS count FROM studentdata WHERE `RC Name` IS NOT NULL"
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500
        total = results[0]['count'] if results else 0
        response_data = {"total": total}
        set_cache(cached_key, response_data)
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/inout-count', methods=['GET'])
def get_in_out_count():
    """Get overall in/out punch counts - cached"""
    try:
        cached_key = 'inOutCount'
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] inout-count")
            return jsonify(cached_data)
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
        set_cache(cached_key, formatted)
        return jsonify(formatted)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/inout-batch-count', methods=['GET'])
def get_in_out_batch_count():
    """Get in/out punch counts by batch - cached"""
    try:
        cached_key = 'inOutBatchCount'
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] inout-batch-count")
            return jsonify(cached_data)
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
        response_data = {"data": data, "grandTotal": grand_total}
        # Summarize if too many batches
        if len(data) > 5:
            response_data = summarize_large_list(data, max_items=5, summary_type="students")
        set_cache(cached_key, response_data)
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/batches', methods=['GET'])
def get_batches():
    """Get list of all batches - cached"""
    try:
        cached_key = 'batches'
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] batches")
            return jsonify(cached_data)
        query = "SELECT DISTINCT Batch FROM studentdata WHERE Batch IS NOT NULL ORDER BY Batch ASC"
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500
        response_data = [r['Batch'] for r in results]
        # Limit to top 10 for chatbot
        if len(response_data) > 10:
            response_data = response_data[:10]
            response_data.append("... (more available in Demographics menu)")
        set_cache(cached_key, response_data)
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/rc-names', methods=['GET'])
def get_rc_names():
    """Get list of all RC names - cached"""
    try:
        cached_key = 'rcNames'
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] rc-names")
            return jsonify(cached_data)
        query = "SELECT DISTINCT `RC Name` AS RCName FROM studentdata WHERE `RC Name` IS NOT NULL ORDER BY `RC Name` ASC"
        results = execute_query(query)
        if "error" in results:
            return jsonify(results), 500
        response_data = [r['RCName'] for r in results]
        # Limit to top 10 for chatbot
        if len(response_data) > 10:
            response_data = response_data[:10]
            response_data.append("... (more available in Housing Details menu)")
        set_cache(cached_key, response_data)
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/parents-info', methods=['GET'])
def get_parents_info():
    """Get aggregated parents information - cached per params, summarized for large sets"""
    try:
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        rc_name = request.args.get('rcName', '')
        limit = min(int(request.args.get('limit', 100)), 5)  # Default to 5 for chatbot
        offset = (page - 1) * limit
        cached_key = f"parentsInfo:page:{page}:search:{search}:rcName:{rc_name}:limit:{limit}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] parents-info page {page}")
            return jsonify(cached_data)
        where_clauses = []
        params = []
        if search:
            where_clauses.append(
                "(`Student Name` LIKE %s OR `Email ID` LIKE %s OR `Student Cvue No.` LIKE %s OR FatherName LIKE %s OR MotherName LIKE %s OR `RC Name` LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 6)
        if rc_name:
            where_clauses.append("`RC Name` = %s")
            params.append(rc_name)
        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"""
        SELECT id, `Student Name` AS StudentName, `Email ID` AS EmailID, `Student Cvue No.` AS StudentCvueNo, FatherName, `Father Email ID` AS FatherEmailID, `Father Mobile No.` AS FatherMobileNo,
               MotherName, `Mother Email ID` AS MotherEmailID, `Mother Mobile No.` AS MotherMobileNo, `RC Name`
        FROM studentdata{where_str}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        # Summarize for large potential sets (though limited)
        summarized = summarize_large_list(results, max_items=5, summary_type="students")
        set_cache(cached_key, summarized)
        return jsonify(summarized)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/student-info', methods=['GET'])
def get_student_info():
    """Get student information (aggregated or filtered) - cached per params, supports unique, summarized"""
    try:
        # Handle unique values
        if request.args.get('unique'):
            column = request.args.get('column')
            filter_val = request.args.get('filter', '')
            column_map = {'gender': 'Gender', 'batch': 'Batch', 'rcName': 'RC Name'}
            db_field = column_map.get(column)
            if not db_field:
                return jsonify({"error": "Invalid column"}), 400
            cached_key = f"unique:{db_field}:filter:{filter_val}"
            cached_data = get_cache(cached_key)
            if cached_data:
                print(f"[Cache Hit] student-info unique {db_field}")
                return jsonify(cached_data)
            where_str = f" WHERE `{db_field}` LIKE %s" if filter_val else ""
            query = f"SELECT DISTINCT `{db_field}` as value FROM studentdata{where_str} ORDER BY `{db_field}` ASC"
            params = [f"%{filter_val}%"] if filter_val else []
            results = execute_query(query, params)
            if "error" in results:
                return jsonify(results), 500
            vals = sorted([r['value'] for r in results if r['value'] and r['value'] != ''])
            set_cache(cached_key, vals)
            return jsonify(vals)
        # Main query - robust for single lookup by CVUE or name
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        batch = request.args.get('batch', '')
        gender = request.args.get('gender', '')
        rc_name = request.args.get('rcName', '')
        sort_field = request.args.get('sortField', 'id')
        sort_dir = request.args.get('sortDir', 'ASC')
        limit = min(int(request.args.get('limit', 100)), 5)  # Cap at 5 for chatbot
        offset = (page - 1) * limit
        cvue = request.args.get('cvue', '') # New: direct CVUE lookup for single student
        name = request.args.get('name', '') # New: direct name search
        cached_key = f"studentInfo:page:{page}:search:{search}:batch:{batch}:gender:{gender}:rcName:{rc_name}:cvue:{cvue}:name:{name}:sort:{sort_field}:{sort_dir}:limit:{limit}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] student-info page {page}")
            return jsonify(cached_data)
        where_clauses = []
        params = []
        # Robust single student lookup
        if cvue:
            where_clauses.append("`Student Cvue No.` = %s")
            params.append(int(cvue))
            limit = 1 # Single result
            offset = 0
        elif name:
            where_clauses.append("`Student Name` LIKE %s")
            params.append(f"%{name}%")
            limit = 5 # Top 5 matches
            offset = 0
        if search:
            where_clauses.append(
                "(`Student Name` LIKE %s OR `Email ID` LIKE %s OR Batch LIKE %s OR Gender LIKE %s OR HomeTown LIKE %s OR House LIKE %s OR `Student Cvue No.` LIKE %s OR `RC Name` LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 8)
        # Batch, gender, rc_name logic as before...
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
        SELECT id, `Student Name` AS StudentName, `Email ID` AS EmailID, Batch, Gender, DOB, ContactNo, HomeTown, House, Photo, `Student Cvue No.` AS StudentCvueNo,
               FatherName, `Father Email ID` AS FatherEmailID, `Father Mobile No.` AS FatherMobileNo, MotherName, `Mother Email ID` AS MotherEmailID, `Mother Mobile No.` AS MotherMobileNo, `RC Name`
        FROM studentdata{where_str}
        ORDER BY {sort_field} {sort_dir}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        # Summarize for large sets
        summarized = summarize_large_list(results, max_items=5, summary_type="students")
        set_cache(cached_key, summarized)
        return jsonify(summarized)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/housing-details', methods=['GET'])
def get_housing_details():
    """Get housing details with filters - cached per params, summarized"""
    try:
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        rc_name = request.args.get('rcName', '')
        inout = request.args.get('inout', '')
        no_of_days = request.args.get('noOfDays', '')
        limit = min(int(request.args.get('limit', 100)), 5)  # Cap at 5
        offset = (page - 1) * limit
        cached_key = f"housingDetails:page:{page}:search:{search}:rcName:{rc_name}:inout:{inout}:noOfDays:{no_of_days}:limit:{limit}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] housing-details page {page}")
            return jsonify(cached_data)
        where_clauses = []
        params = []
        if search:
            where_clauses.append(
                "(`Student Name` LIKE %s OR `Email ID` LIKE %s OR `Student Cvue No.` LIKE %s OR `RC Name` LIKE %s OR `Housing Block` LIKE %s OR `House Category` LIKE %s OR `IN-OUT` LIKE %s OR House LIKE %s)"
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
                where_clauses.append("`No.of Days` = %s")
                params.append(float(no_of_days))
            elif no_of_days == '>3':
                where_clauses.append("`No.of Days` > %s")
                params.append(3.0)
        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"""
        SELECT id, `Student Name` AS StudentName, `Email ID` AS EmailID, `Student Cvue No.` AS StudentCvueNo, `RC Name`, House, `Housing Block` AS HousingBlock, `House Category` AS HouseCategory, `No.of Days` AS NoOfDays, `IN-OUT`
        FROM studentdata{where_str}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        summarized = summarize_large_list(results, max_items=5, summary_type="students")
        set_cache(cached_key, summarized)
        return jsonify(summarized)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/tracking-info', methods=['GET'])
def get_tracking_info():
    """Get general tracking information with filters - cached per params, summarized"""
    try:
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        inout = request.args.get('inout', '')
        rc_name = request.args.get('rcName', '')
        limit = min(int(request.args.get('limit', 100)), 5)  # Cap at 5
        offset = (page - 1) * limit
        cached_key = f"trackingInfo:page:{page}:search:{search}:inout:{inout}:rcName:{rc_name}:limit:{limit}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] tracking-info page {page}")
            return jsonify(cached_data)
        where_clauses = []
        params = []
        if search:
            where_clauses.append(
                "(`Student Name` LIKE %s OR `Student Cvue No.` LIKE %s OR `Email ID` LIKE %s OR `IN-OUT` LIKE %s OR `Device Name` LIKE %s OR `RC Name` LIKE %s)"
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
        SELECT id, `Student Name` AS StudentName, `Student Cvue No.` AS StudentCvueNo, `Email ID` AS EmailID, `IN-OUT`, `No.of Days` AS NoOfDays, `Device Name` AS DeviceName, `Last Punch Date` AS LastPunchDate, DeviceId, `RC Name`
        FROM studentdata{where_str}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        summarized = summarize_large_list(results, max_items=5, summary_type="students")
        set_cache(cached_key, summarized)
        return jsonify(summarized)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/tracking-by-date', methods=['GET'])
def get_tracking_by_last_punch_date():
    """Get tracking info filtered by last punch date - cached per params, summarized"""
    from_date = request.args.get('fromDate')
    to_date = request.args.get('toDate')
    if not from_date and not to_date:
        return jsonify({"error": "At least one date (fromDate or toDate) is required"}), 400
    try:
        page = int(request.args.get('page', 1))
        search = request.args.get('search', '')
        inout = request.args.get('inout', '')
        limit = min(int(request.args.get('limit', 100)), 5)  # Cap at 5
        offset = (page - 1) * limit
        cached_key = f"trackingByDate:page:{page}:search:{search}:inout:{inout}:from:{from_date}:to:{to_date}:limit:{limit}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] tracking-by-date {from_date}-{to_date}")
            return jsonify(cached_data)
        where_clauses = []
        params = []
        if search:
            where_clauses.append(
                "(`Student Name` LIKE %s OR `Student Cvue No.` LIKE %s OR `Email ID` LIKE %s OR `IN-OUT` LIKE %s OR `Device Name` LIKE %s)"
            )
            search_param = f"%{search}%"
            params.extend([search_param] * 5)
        if inout:
            where_clauses.append("`IN-OUT` = %s")
            params.append(inout)
        date_conditions = []
        if from_date:
            date_conditions.append("`Last Punch Date` >= %s")
            params.append(f"{from_date} 00:00:00")
        if to_date:
            date_conditions.append("`Last Punch Date` <= %s")
            params.append(f"{to_date} 23:59:59")
        if date_conditions:
            where_clauses.append(" AND ".join(date_conditions))
        where_str = " WHERE " + " AND ".join(where_clauses) if where_clauses else ""
        query = f"""
        SELECT id, `Student Name` AS StudentName, `Student Cvue No.` AS StudentCvueNo, `Email ID` AS EmailID, `IN-OUT`, `No.of Days` AS NoOfDays, `Device Name` AS DeviceName, `Last Punch Date` AS LastPunchDate, DeviceId
        FROM studentdata{where_str}
        LIMIT %s OFFSET %s
        """
        params.extend([limit, offset])
        results = execute_query(query, params)
        if "error" in results:
            return jsonify(results), 500
        summarized = summarize_large_list(results, max_items=5, summary_type="students")
        set_cache(cached_key, summarized)
        return jsonify(summarized)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/students/<cvue>', methods=['GET'])
def get_student_by_cvue(cvue):
    """Get full profile by CVUE ID - robust, cached per CVUE"""
    try:
        cached_key = f"studentByCvue:{cvue}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] student-by-cvue {cvue}")
            if "error" in cached_data:
                return jsonify(cached_data), 404
            return jsonify(cached_data)
        query = """
        SELECT * FROM studentdata WHERE `Student Cvue No.` = %s
        """
        results = execute_query(query, [int(cvue)])
        if "error" in results:
            return jsonify(results), 500
        if results:
            response_data = results[0]
        else:
            response_data = {"error": "Student not found"}
        set_cache(cached_key, response_data)
        if "error" in response_data:
            return jsonify(response_data), 404
        return jsonify(response_data)
    except ValueError:
        return jsonify({"error": "Invalid CVUE ID"}), 400
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/nightout/logs', methods=['GET'])
def get_nightout_logs():
    """Get nightout logs with email status, optionally filtered... summarized for large sets"""
    try:
        page = int(request.args.get('page', 1))
        limit = min(int(request.args.get('limit', 100)), 5)  # Cap at 5 for chatbot
        offset = (page - 1) * limit
        q = request.args.get('q', '').strip()
        batch_filter = request.args.get('batch', '').strip()
        rc_filter = request.args.get('rc', '').strip()
        email_status = request.args.get('emailStatus', '').strip().lower()
        cached_key = f"nightoutLogs:page:{page}:limit:{limit}:q:{q}:batch:{batch_filter}:rc:{rc_filter}:emailStatus:{email_status}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] nightout-logs page {page}")
            return jsonify(cached_data)
        # Build WHERE
        where_parts = ['1=1']
        replacements = {}
        if q:
            where_parts.append(
                "(`Student Name` LIKE :q OR `CVUE Student Number` LIKE :q OR `Batch` LIKE :q OR `Email ID` LIKE :q)"
            )
            replacements['q'] = f"%{q}%"
        if batch_filter:
            where_parts.append("`Batch` = :batch")
            replacements['batch'] = batch_filter
        if rc_filter:
            where_parts.append("`RC Name` LIKE :rc")
            replacements['rc'] = f"%{rc_filter}%"
        join_sql = """
        LEFT JOIN `email_logs` AS el ON el.`nightout_log_id` = `NightoutLogs`.`id`
        AND el.`sent_at` = (
          SELECT MAX(`sent_at`) FROM `email_logs` AS sub_el
          WHERE sub_el.`nightout_log_id` = `NightoutLogs`.`id`
        )
        """
        if email_status == 'success':
            where_parts.append('el.`success` = 1')
        elif email_status == 'failed':
            where_parts.append('el.`success` = 0')
        elif email_status == 'notsent':
            where_parts.append('el.`success` IS NULL')
        where_sql = ' AND '.join(where_parts)
        # Count
        count_query = f"""
        SELECT COUNT(DISTINCT `NightoutLogs`.`id`) AS cnt
        FROM `NightoutLogs` {join_sql}
        WHERE {where_sql}
        """
        count_results = execute_query(count_query, list(replacements.values()))
        if "error" in count_results:
            return jsonify(count_results), 500
        total = int(count_results[0]['cnt']) if count_results else 0
        # Select
        select_query = f"""
        SELECT
          `NightoutLogs`.`id` AS `id`,
          `CVUE Student Number` AS `cvue`,
          `Student Name` AS `studentName`,
          `Batch` AS `batch`,
          `Gender` AS `gender`,
          `Email ID` AS `emailId`,
          `RC Name` AS `rcName`,
          `IN-OUT` AS `inOut`,
          `Device Name` AS `deviceName`,
          DeviceId AS `deviceId`,
          `Last Punch Date` AS `lastPunchDate`,
          `Father Email ID` AS `fatherEmailId`,
          `Mother Email ID` AS `motherEmailId`,
          `NightoutLogs`.`createdAt` AS `createdAt`,
          el.`success` AS `emailSuccess`,
          el.`sent_at` AS `emailSentAt`
        FROM `NightoutLogs`
        {join_sql}
        WHERE {where_sql}
        ORDER BY `NightoutLogs`.`createdAt` DESC
        LIMIT %s OFFSET %s
        """
        select_params = list(replacements.values()) + [limit, offset]
        results = execute_query(select_query, select_params)
        if "error" in results:
            return jsonify(results), 500
        # Normalize dates
        normalized = []
        for r in results:
            normalized.append({
                "id": r['id'],
                "cvue": r['cvue'],
                "studentName": r['studentName'],
                "batch": r['batch'],
                "gender": r['gender'],
                "emailId": r['emailId'],
                "rcName": r['rcName'],
                "inOut": r['inOut'],
                "deviceName": r['deviceName'],
                "deviceId": r['deviceId'],
                "lastPunchDate": r['lastPunchDate'],
                "fatherEmailId": r['fatherEmailId'],
                "motherEmailId": r['motherEmailId'],
                "createdAt": r['createdAt'],
                "emailSuccess": r['emailSuccess'],
                "emailSentAt": r['emailSentAt']
            })
        # Summarize for nightout logs
        summarized = summarize_large_list(normalized, max_items=5, summary_type="nightout")
        summarized["total"] = total
        summarized["page"] = page
        summarized["totalPages"] = max(1, (total + limit - 1) // limit)
        set_cache(cached_key, summarized)
        return jsonify(summarized)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
# Employee endpoints from Infirmary DB
@app.route('/employees/by-code', methods=['GET'])
def get_employee_by_code():
    """Get full profile of an employee/student by EmployeeCode - cached per code"""
    try:
        code = request.args.get('code')
        if not code:
            return jsonify({"error": "Code is required"}), 400
        cached_key = f"employeeByCode:{code}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] employee-by-code {code}")
            if "error" in cached_data:
                return jsonify(cached_data), 404
            return jsonify(cached_data)
        query = """
        SELECT EmployeeName, Batch, Gender, DOB, Email, EmployeePhoto, FatherMobileNo, MotherMobileNo, BLOODGROUP
        FROM employeestudentmaster
        WHERE EmployeeCode = %s
        """
        results = execute_infirmary_query(query, [code])
        if "error" in results:
            return jsonify(results), 500
        if results:
            response_data = results[0]
        else:
            response_data = {"error": "Employee not found"}
        set_cache(cached_key, response_data)
        if "error" in response_data:
            return jsonify(response_data), 404
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/employees', methods=['GET'])
def get_employees():
    """Get paginated list of employees/students - cached per page, summarized"""
    try:
        page = int(request.args.get('page', 1))
        limit = min(int(request.args.get('limit', 50)), 5)  # Cap at 5
        offset = (page - 1) * limit
        cached_key = f"employees:page:{page}:limit:{limit}"
        cached_data = get_cache(cached_key)
        if cached_data:
            print(f"[Cache Hit] employees page {page}")
            return jsonify(cached_data)
        # Count
        count_query = "SELECT COUNT(*) as total FROM employeestudentmaster"
        count_results = execute_infirmary_query(count_query)
        if "error" in count_results:
            return jsonify(count_results), 500
        total = int(count_results[0]['total']) if count_results else 0
        # Select
        query = """
        SELECT EmployeeCode, EmployeeName, Batch, Gender, DOB, Email, EmployeePhoto, FatherMobileNo, MotherMobileNo, BLOODGROUP
        FROM employeestudentmaster
        LIMIT %s OFFSET %s
        """
        results = execute_infirmary_query(query, [limit, offset])
        if "error" in results:
            return jsonify(results), 500
        # Summarize
        summarized_data = summarize_large_list(results, max_items=5, summary_type="employees")  # Assuming "employees" type
        response_data = {
            "totalRecords": total,
            "currentPage": page,
            "pageSize": limit,
            "data": summarized_data["data"],
            "summary": summarized_data["summary"]
        }
        set_cache(cached_key, response_data)
        return jsonify(response_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@app.route('/health', methods=['GET'])
def health():
    return jsonify({"status": "healthy"})
if __name__ == "__main__":
    print("Starting AI Data API Server on port 5002...")
    app.run(host='127.0.0.1', port=5002, debug=False)