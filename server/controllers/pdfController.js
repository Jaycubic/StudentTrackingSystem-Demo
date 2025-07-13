const axios = require('axios');
const path = require('path');
const fs = require('fs');
const { getStudentsByIdsForPDF } = require('../service/studentService');

const getPhotoPath = (photoId) => {
  const photoDir = '/opt/View/StudentTrackingSystem/server/Photos';
  const extensions = ['.jpg', '.jpeg', '.png'];
  for (const ext of extensions) {
    const filePath = path.join(photoDir, `${photoId}${ext}`);
    if (fs.existsSync(filePath)) {
      return filePath;
    }
  }
  return null;
};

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

    // Fetch student data
    const students = await getStudentsByIdsForPDF(parsedStudentCvueNos);
    console.log('Students fetched:', students);
    if (students.length === 0) {
      return res.status(404).json({ message: 'No students found for the provided StudentCvueNo values' });
    }

    // Prepare student data for Python service
    const studentsForPDF = students.map(student => {
      const photoPath = getPhotoPath(student.Photo);
      const photoBase64 = photoPath ? fs.readFileSync(photoPath).toString('base64') : null;
      return {
        StudentName: student.StudentName,
        Batch: student.Batch,
        DOB: student.DOB ? new Date(student.DOB).toLocaleDateString('en-US', {
          month: 'short',
          day: '2-digit',
          year: 'numeric'
        }) : 'N/A',
        Photo: photoBase64
      };
    });

    // Call the Python service
    const response = await axios.post('http://localhost:5001/generate_pdf', { students: studentsForPDF });
    const pdfPath = response.data.path;

    // Construct a URL for the frontend
    const pdfUrl = `/generated_pdfs/${path.basename(pdfPath)}`;
    res.json({ message: 'PDF generated successfully', path: pdfUrl });
  } catch (error) {
    console.error('Error in triggerPDFGeneration:', error);
    res.status(500).json({ message: 'Failed to generate PDF', error: error.message });
  }
};

module.exports = {
  triggerPDFGeneration,
};
