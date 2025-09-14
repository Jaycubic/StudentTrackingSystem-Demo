const multer = require('multer');
const path = require('path');
const fs = require('fs');
const XLSX = require('xlsx');
const { PDFDocument, StandardFonts, rgb, TextAlignment } = require('pdf-lib');
const fontkit = require('fontkit'); // Import fontkit
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const StudentCertificates = require('../models/StudentCertificates');

// --- Helper function to format date to "Month, DayOrdinal Year" ---
const formatDate = (dateInput) => {
  if (!dateInput) return 'N/A';
  let d;
  if (typeof dateInput === 'string') {
    d = new Date(dateInput);
  } else if (dateInput instanceof Date) {
    d = dateInput;
  } else {
    return 'N/A';
  }
  if (isNaN(d.getTime())) return 'N/A';

  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const month = months[d.getMonth()];
  const day = d.getDate();
  const year = d.getFullYear();

  const getOrdinal = (n) => {
    if (n > 3 && n < 21) return 'th';
    switch (n % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  };

  const ordinal = getOrdinal(day);
  return `${month}, ${day}${ordinal} ${year}`;
};

// --- Multer / upload setup ---
const uploadPath = '/opt/View/StudentTrackingSystem/server/excelUploads';

if (!fs.existsSync(uploadPath)) {
  fs.mkdirSync(uploadPath, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    const dateStr = `${dd}_${mm}_${yyyy}`;
    const originalName = path.basename(file.originalname, path.extname(file.originalname));
    const ext = path.extname(file.originalname).toLowerCase();
    const newFilename = `${dateStr}_${originalName}${ext}`;
    cb(null, newFilename);
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const filetypes = /xls|xlsx|csv/;
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
    if (extname) {
      return cb(null, true);
    }
    cb(new Error('Only XLS, XLSX, and CSV files are allowed'));
  },
}).single('file');

// --- Handler: upload student certificates via Excel ---
const uploadStudentCertificates = async (req, res) => {
  upload(req, res, async (err) => {
    if (err) {
      console.error('Multer error:', err);
      return res.status(400).json({ message: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }
    const filePath = req.file.path;
    try {
      const workbook = XLSX.readFile(filePath);
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
      if (jsonData.length === 0) {
        throw new Error('Empty file');
      }
      const rawHeaders = jsonData[0];
      const headers = rawHeaders.map(h => h ? h.toString().trim() : '');
      const expectedHeaders = [
        'Rank',
        'Student Num',
        'Name',
        'Degree',
        'AcademicYear',
        'Semester',
        'Dean',
        'Gender',
        'Date',
        'Design'
      ];
      const mismatches = [];
      if (headers.length !== expectedHeaders.length) {
        throw new Error(`Expected ${expectedHeaders.length} columns, but found ${headers.length}`);
      }
      for (let i = 0; i < headers.length; i++) {
        if (headers[i] !== expectedHeaders[i]) {
          mismatches.push(`Column ${i + 1}: expected '${expectedHeaders[i]}' but found '${headers[i]}'`);
        }
      }
      if (mismatches.length > 0) {
        throw new Error(`Header mismatches: ${mismatches.join('; ')}. Please correct the column names in your Excel file to exactly match the expected headers (case-sensitive, no extra spaces).`);
      }
      const records = [];
      for (let i = 1; i < jsonData.length; i++) {
        const rawRow = jsonData[i];
        const row = rawRow.map(cell => cell ? cell.toString().trim() : '');
        if (row.length === 0 || row.some(cell => cell === '' && i > 0)) { // Allow empty for headers only
          console.error(`Skipping invalid row ${i + 1}`);
          continue;
        }
        if (row.length < expectedHeaders.length) {
          console.error(`Row ${i + 1} has insufficient columns, skipping`);
          continue;
        }
        const rawDate = rawRow[8]; // Use rawRow for better date parsing
        let dateStr = null;
        if (rawDate) {
          let parsed;
          if (typeof rawDate === 'number') {
            // Handle Excel serial date
            const epoch = new Date(1899, 11, 30); // Excel epoch
            parsed = new Date(epoch.getTime() + rawDate * 86400000);
          } else {
            parsed = new Date(rawDate);
          }
          if (!isNaN(parsed.getTime())) {
            const year = parsed.getFullYear();
            const month = String(parsed.getMonth() + 1).padStart(2, '0');
            const day = String(parsed.getDate()).padStart(2, '0');
            dateStr = `${year}-${month}-${day}`;
          }
        }
        const record = {
          Rank: row[0] || '',
          StudentNum: row[1] || '',
          Name: row[2] || '',
          Degree: row[3] || null,
          AcademicYear: row[4] || null,
          Semester: row[5] || null,
          Dean: row[6] || null,
          Gender: row[7] || null,
          Date: dateStr,
          Design: row[9] || null,
        };
        records.push(record);
      }
      if (records.length === 0) {
        throw new Error('No valid records found after processing');
      }
      const result = await StudentCertificates.bulkCreate(records);
      console.log(`Successfully inserted ${result.length} records`);
      res.status(200).json({
        message: 'Student certificates data uploaded successfully',
        inserted: result.length,
      });
    } catch (error) {
      console.error('Error processing file:', error);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      return res.status(400).json({ message: error.message });
    }
  });
};

// --- Handler: get certificates (paginated with search and degree filter) ---
const getCertificates = async (req, res) => {
  try {
    const { page = 1, search = '', degree = '' } = req.query;
    const limit = 100;
    const offset = (page - 1) * limit;
    const where = {};
    if (search) {
      where[Op.or] = [
        { Name: { [Op.like]: `%${search}%` } },
        { StudentNum: { [Op.like]: `%${search}%` } },
        { Degree: { [Op.like]: `%${search}%` } },
        { AcademicYear: { [Op.like]: `%${search}%` } },
        { Semester: { [Op.like]: `%${search}%` } },
        { Gender: { [Op.like]: `%${search}%` } },
        { Rank: { [Op.like]: `%${search}%` } },
      ];
    }
    if (degree) {
      where.Degree = degree;
    }
    const certificates = await StudentCertificates.findAll({
      where,
      limit,
      offset,
      order: [['id', 'ASC']],
    });
    const uniqueDegreesQuery = await StudentCertificates.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('Degree')), 'Degree']],
      where: { Degree: { [Op.not]: null } },
      order: [['Degree', 'ASC']],
    });
    const uniqueDegrees = uniqueDegreesQuery.map(d => d.Degree);
    res.json({ certificates, uniqueDegrees });
  } catch (error) {
    console.error('Error fetching certificates:', error);
    res.status(500).json({ message: 'Error fetching certificates: ' + error.message });
  }
};

// --- Handler: get total count (with search and degree filter) ---
const getTotalCount = async (req, res) => {
  try {
    const { search = '', degree = '' } = req.query;
    const where = {};
    if (search) {
      where[Op.or] = [
        { Name: { [Op.like]: `%${search}%` } },
        { StudentNum: { [Op.like]: `%${search}%` } },
        { Degree: { [Op.like]: `%${search}%` } },
        { AcademicYear: { [Op.like]: `%${search}%` } },
        { Semester: { [Op.like]: `%${search}%` } },
        { Gender: { [Op.like]: `%${search}%` } },
        { Rank: { [Op.like]: `%${search}%` } },
      ];
    }
    if (degree) {
      where.Degree = degree;
    }
    const count = await StudentCertificates.count({ where });
    res.json({ count });
  } catch (error) {
    console.error('Error fetching count:', error);
    res.status(500).json({ message: 'Error fetching total count: ' + error.message });
  }
};

// --- Handler: get unique degrees ---
const getUniqueDegrees = async (req, res) => {
  try {
    const degrees = await StudentCertificates.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('Degree')), 'Degree']],
      where: { Degree: { [Op.not]: null } },
      order: [['Degree', 'ASC']],
    });
    res.json(degrees.map(d => d.Degree));
  } catch (error) {
    console.error('Error fetching unique degrees:', error);
    res.status(500).json({ message: 'Error fetching unique degrees: ' + error.message });
  }
};

// --- Handler: trigger certificate generation (creates PDF) ---
const triggerCertificateGeneration = async (req, res) => {
  try {
    const { studentIds } = req.body;
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ message: 'Student IDs are required and must be an array' });
    }

    const ids = studentIds.map(Number).filter(n => !isNaN(n));
    if (ids.length === 0) {
      return res.status(400).json({ message: 'All student IDs must be valid numbers' });
    }

    const students = await StudentCertificates.findAll({ where: { id: { [Op.in]: ids } } });
    if (!students.length) {
      return res.status(404).json({ message: 'No students found for those IDs' });
    }

    // Group students by Degree
    const degreeGroups = {};
    students.forEach(s => {
      const degree = s.Degree || 'Unknown';
      if (!degreeGroups[degree]) {
        degreeGroups[degree] = [];
      }
      degreeGroups[degree].push(s);
    });

    // Template mapping
    const degreeTemplates = {
      "Master of Business Administration (Communications Management)": '/opt/View/StudentTrackingSystem/server/controllers/MasterBACA.pdf',
      "Bachelor of Design": '/opt/View/StudentTrackingSystem/server/controllers/BDES.pdf',
      "Master of Business Administration": '/opt/View/StudentTrackingSystem/server/controllers/MasterBA.pdf',
      "Bachelor of Arts": '/opt/View/StudentTrackingSystem/server/controllers/BA.pdf',
      "Bachelor of Science": '/opt/View/StudentTrackingSystem/server/controllers/Bsc.pdf',
      "Bachelor of Business Administration": '/opt/View/StudentTrackingSystem/server/controllers/BBA.pdf',
      "Bachelor of Business Administration  (Communications Management)": '/opt/View/StudentTrackingSystem/server/controllers/BBACA.pdf',
      "UnderGraduate": '/opt/View/StudentTrackingSystem/server/controllers/UG.pdf'
    };

    const unsupportedDegrees = [];
    let hasValidPages = false;
    const finalDoc = await PDFDocument.create();
    const regularFontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf');
    const italicFontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Italic.ttf');
    const boldFontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold.ttf');
    const boldItalicFontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold_Italic.ttf');

    for (const [degree, group] of Object.entries(degreeGroups)) {
      const templatePath = degreeTemplates[degree];
      if (!templatePath || !fs.existsSync(templatePath)) {
        unsupportedDegrees.push(degree);
        console.warn(`No template for degree: ${degree}`);
        continue;
      }

      const templateBytes = fs.readFileSync(templatePath);
      hasValidPages = true;

      for (const s of group) {
        const pdf = await PDFDocument.load(templateBytes);
        pdf.registerFontkit(fontkit);
        const timesNewRomanFont = await pdf.embedFont(regularFontBytes);
        const timesNewRomanItalicFont = await pdf.embedFont(italicFontBytes);
        const timesNewRomanBoldFont = await pdf.embedFont(boldFontBytes);
        const timesNewRomanBoldItalicFont = await pdf.embedFont(boldItalicFontBytes);
        const form = pdf.getForm();
        const page = pdf.getPages()[0];

        // Map Gender to He/She
        const upperGender = s.Gender ? s.Gender.toUpperCase() : '';
        const genderValue = upperGender === 'MALE' ? 'He' : (upperGender === 'FEMALE' ? 'She' : (s.Gender || 'N/A'));

        // Determine Gender 2 based on genderValue
        let gender2Value = '';
        if (genderValue.toLowerCase() === 'she') {
          gender2Value = 'her';
        } else if (genderValue.toLowerCase() === 'he') {
          gender2Value = 'his';
        }

        // Format Date to "September, 16th 2025"
        const dateValue = formatDate(s.Date);

        const fields = [
          { label: 'Name', value: s.Name || 'N/A', fontSize: 28 },
          { label: 'Rank', value: s.Rank || 'N/A', fontSize: 28 },
          { label: 'Semester', value: s.Semester || 'N/A', fontSize: 28 },
          { label: 'AcademicYear', value: s.AcademicYear || 'N/A', fontSize: 28 },
          { label: 'Gender', value: genderValue, fontSize: 18 },
          { label: 'Gender 2', value: gender2Value, fontSize: 18 },
          { label: 'Date', value: dateValue, fontSize: 7 }
        ];

        for (const fieldInfo of fields) {
          try {
            const field = form.getTextField(fieldInfo.label);
            field.setText(fieldInfo.value);
            field.setFontSize(fieldInfo.fontSize);
            let fontToUse;
            if (fieldInfo.label === 'Name') {
              fontToUse = timesNewRomanBoldFont;
            } else if (fieldInfo.label === 'Semester' || fieldInfo.label === 'AcademicYear') {
              fontToUse = timesNewRomanBoldItalicFont;
            } else if (fieldInfo.label === 'Gender' || fieldInfo.label === 'Gender 2') {
              fontToUse = timesNewRomanItalicFont;
            } else {
              fontToUse = timesNewRomanBoldItalicFont;
            }
            if (['Name', 'Rank', 'Semester'].includes(fieldInfo.label)) {
              field.setAlignment(TextAlignment.Center);
            }
            field.updateAppearances(fontToUse);
          } catch (e) {
            console.warn(`Field ${fieldInfo.label} not found or error:`, e);
          }
        }

        form.flatten();
        const [copiedPage] = await finalDoc.copyPages(pdf, [0]);
        finalDoc.addPage(copiedPage);
      }
    }

    if (!hasValidPages) {
      const message = unsupportedDegrees.length > 0
        ? `Currently There are No certificate Template For the Selected Degree: ${unsupportedDegrees.join(', ')}. Please Contact Administrator For Further Settings`
        : 'No valid students found for PDF generation';
      return res.status(400).json({ message });
    }

    const outputDir = '/opt/View/StudentTrackingSystem/server/generated_pdfs';
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `student_certificates_${Date.now()}.pdf`);

    const pdfBytes = await finalDoc.save();
    fs.writeFileSync(outputPath, pdfBytes);
    console.log(`PDF saved to ${outputPath}`);

    const pdfUrl = `/generated_pdfs/${path.basename(outputPath)}`;
    let message = 'Certificates generated successfully';
    if (unsupportedDegrees.length > 0) {
      message += `. Note: Certificates could not be generated for degrees: ${unsupportedDegrees.join(', ')} due to missing templates. Please contact administrator.`;
    }
    res.json({ message, path: pdfUrl });

    // NOTE: Email sending has been removed. If you want to re-enable email reports later,
    // add a mailer and call it here.
    if (req.user?.userId) {
      console.log(`Certificate generation completed for user ${req.user.userId}. Email sending is disabled in this build.`);
    } else {
      console.error('User not authenticated');
    }
  } catch (error) {
    console.error('Error in triggerCertificateGeneration:', error);
    res.status(500).json({ message: 'Failed to generate certificates: ' + error.message });
  }
};

module.exports = {
  uploadStudentCertificates,
  triggerCertificateGeneration,
  getCertificates,
  getTotalCount,
  getUniqueDegrees
};
