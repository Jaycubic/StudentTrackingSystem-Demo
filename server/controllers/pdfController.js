// /opt/View/StudentTrackingSystem/server/controllers/pdfController.js
const axios = require('axios');
const path = require('path');
const { getStudentsByIdsForPDF } = require('../service/studentService'); // Import the function

const triggerPDFGeneration = async (req, res) => {
  try {
    const { studentIds } = req.body;
    console.log('Received studentIds (StudentCvueNo):', studentIds);
    
    // Validate input
    if (!studentIds || !Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ message: 'Student IDs are required and must be an array' });
    }

    const parsedStudentCvueNos = studentIds.map(id => parseInt(id, 10)).filter(id => !isNaN(id));
    if (parsedStudentCvueNos.length === 0) {
      return res.status(400).json({ message: 'All student IDs must be valid numbers' });
    }

    // Fetch student data using the imported function
    const students = await getStudentsByIdsForPDF(parsedStudentCvueNos);
    console.log('Students fetched:', students);
    if (students.length === 0) {
      return res.status(404).json({ message: 'No students found for the provided StudentCvueNo values' });
    }

    // Call the Python service to generate the PDF
    const response = await axios.post('http://localhost:5001/generate_pdf', { students }, {
      responseType: 'arraybuffer' // Handle binary PDF data
    });

    // Send the PDF buffer directly to the frontend
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=student_ids.pdf');
    res.send(Buffer.from(response.data));
  } catch (error) {
    console.error('Error in triggerPDFGeneration:', error);
    res.status(500).json({ message: 'Failed to generate PDF', error: error.message });
  }
};

module.exports = {
  triggerPDFGeneration,
};
