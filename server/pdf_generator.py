from flask import Flask, request, send_file
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
import os
import time

app = Flask(__name__)

@app.route('/generate_pdf', methods=['POST'])
def generate_pdf():
    try:
        # Get student data from the request
        data = request.json
        students = data['students']
        
        # Ensure the output directory exists
        output_dir = "/opt/View/StudentTrackingSystem/server/generated_pdfs"
        os.makedirs(output_dir, exist_ok=True)
        
        # Generate a unique PDF filename
        pdf_path = f"{output_dir}/student_ids_{int(time.time())}.pdf"
        
        # Create the PDF
        c = canvas.Canvas(pdf_path, pagesize=letter)
        y_position = 750  # Starting y-coordinate
        
        for student in students:
            # Write student details to the PDF
            c.drawString(100, y_position, f"Name: {student['StudentName']}")
            c.drawString(100, y_position - 20, f"Batch: {student['Batch']}")
            c.drawString(100, y_position - 40, f"DOB: {student['DOB']}")
            y_position -= 60  # Move down for the next student
            
            # Start a new page if we've added 5 students (adjust as needed)
            if y_position < 100:
                c.showPage()
                y_position = 750
        
        c.save()
        
        # Return the generated PDF as a file
        return send_file(pdf_path, as_attachment=True)
    except Exception as e:
        return {"error": str(e)}, 500

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5001, debug=True)
