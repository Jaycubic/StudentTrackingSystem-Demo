const { PDFDocument } = require('pdf-lib');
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
  console.warn(`Photo not found for ID ${photoId} in ${photoDir}`);
  return null;
};

const triggerPDFGeneration = async (req, res) => {
  try {
    const { studentIds } = req.body;
    console.log('Received studentIds (StudentCvueNo):', studentIds);

    if (!studentIds || !Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ message: 'Student IDs are required and must be an array' });
    }

    const parsedStudentCvueNos = studentIds.map(id => parseInt(id, 10)).filter(id => !isNaN(id));
    if (parsedStudentCvueNos.length === 0) {
      return res.status(400).json({ message: 'All student IDs must be valid numbers' });
    }

    const students = await getStudentsByIdsForPDF(parsedStudentCvueNos);
    console.log('Students fetched:', students);
    if (students.length === 0) {
      return res.status(404).json({ message: 'No students found for the provided StudentCvueNo values' });
    }

    const studentsForPDF = students.map(student => {
      const photoPath = getPhotoPath(student.Photo);
      let photoBase64 = null;
      if (photoPath) {
        try {
          photoBase64 = fs.readFileSync(photoPath).toString('base64');
          console.log(`Photo encoded for ${student.StudentName}: ${photoPath}`);
        } catch (err) {
          console.error(`Failed to encode photo ${photoPath}:`, err);
        }
      }
      return {
        StudentName: student.StudentName || 'N/A',
        StudentCvueNo: student.StudentCvueNo || 'N/A',
        DOB: student.DOB ? new Date(student.DOB).toLocaleDateString('en-US', {
          month: 'short',
          day: '2-digit',
          year: 'numeric'
        }) : 'N/A',
        Validity: student.Validity || 'N/A',
        Blood: student.Blood || 'N/A',
        Batch: student.Batch || 'N/A',
        Photo: photoBase64
      };
    });

    // Define paths for template and output
    const templatePath = '/opt/View/StudentTrackingSystem/server/controllers/IDtemplate.pdf';
    const outputDir = '/opt/View/StudentTrackingSystem/server/generated_pdfs';
    const timestamp = Date.now();
    const outputPath = path.join(outputDir, `student_ids_${timestamp}.pdf`);

    // Ensure output directory exists
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    // Load the PDF template
    const templateBytes = fs.readFileSync(templatePath);
    const pdfDoc = await PDFDocument.load(templateBytes);

    // Get the form from the PDF
    const form = pdfDoc.getForm();

    // Define field names
    const fieldNames = {
      Name: 'Name',
      StudentID: 'StudentID',
      DOB: 'DOB',
      Validity: 'Validity',
      Blood: 'Blood',
      Batch: 'Batch',
      Photo: 'Photo'
    };

    // Fill form fields for each student
    for (let i = 0; i < studentsForPDF.length; i++) {
      const student = studentsForPDF[i];
      const slot = i % 5; // Assuming 5 students per page

      // Fill text fields
      for (const [label, key] of Object.entries(fieldNames)) {
        if (label !== 'Photo') {
          let fieldName;
          if (slot === 0) {
            fieldName = fieldNames[label]; // e.g., "Name"
          } else {
            fieldName = `${fieldNames[label]} ${slot + 1}`; // e.g., "Name 2"
          }
          try {
            const field = form.getTextField(fieldName);
            field.setText(student[key]);
            field.setFontSize(8); // Reduce font size to ensure text fits
          } catch (err) {
            console.warn(`Field ${fieldName} not found or error setting text:`, err);
          }
        }
      }

      // Handle photo
      if (student.Photo) {
        let photoFieldName;
        if (slot === 0) {
          photoFieldName = "Photo"; // e.g., "Photo"
        } else {
          photoFieldName = `Photo ${slot + 1}`; // e.g., "Photo 2"
        }
        try {
          const photoField = form.getTextField(photoFieldName);
          const widgets = photoField.acroField.getWidgets();
          if (widgets.length > 0) {
            const widget = widgets[0];
            const rect = widget.getRectangle();
            const page = pdfDoc.getPages()[0]; // Assuming all fields are on the first page
            const imageBytes = Buffer.from(student.Photo, 'base64');
            const image = await pdfDoc.embedJpg(imageBytes); // Adjust to embedPng if needed
            const scale = Math.min(rect.width / image.width, rect.height / image.height);
            const scaledWidth = image.width * scale;
            const scaledHeight = image.height * scale;
            const x = rect.x + (rect.width - scaledWidth) / 2;
            const y = rect.y + (rect.height - scaledHeight) / 2;
            page.drawImage(image, {
              x: x,
              y: y,
              width: scaledWidth,
              height: scaledHeight,
            });
          }
        } catch (err) {
          console.warn(`Error placing photo for ${photoFieldName}:`, err);
        }
      }
    }

    // Save the modified PDF
    const pdfBytes = await pdfDoc.save();
    fs.writeFileSync(outputPath, pdfBytes);
    console.log(`PDF saved to ${outputPath}`);

    const pdfUrl = `/generated_pdfs/${path.basename(outputPath)}`;
    res.json({ message: 'PDF generated successfully', path: pdfUrl });
  } catch (error) {
    console.error('Error in triggerPDFGeneration:', error);
    res.status(500).json({ message: 'Failed to generate PDF', error: error.message });
  }
};

module.exports = { triggerPDFGeneration };
