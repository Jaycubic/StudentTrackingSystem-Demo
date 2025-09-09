const multer = require('multer');
const path = require('path');
const fs = require('fs');
const XLSX = require('xlsx');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const fontkit = require('fontkit'); // Import fontkit
const { Op } = require('sequelize');
const StudentCertificates = require('../models/StudentCertificates');
const redis = require('redis');
const { User } = require('../models');

// --- Redis client setup ---
const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

// Assume redisClient is connected globally; connect if needed
redisClient.connect().catch(console.error);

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
// NOTE: changed to `const uploadStudentCertificates = ...` to ensure the identifier exists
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
        'Semester 4 CGPA',
        'Major',
        'Minor',
        'Disciplinary Action',
        'Dues',
        'Documents',
        'Academic Integrity',
        'Academic Monitoring & Review Committee',
        'Program Office Comments'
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
        const record = {
          Rank: row[0] || '',
          StudentNum: row[1] || '',
          Name: row[2] || '',
          Semester4CGPA: row[3] || '',
          Major: row[4] || '',
          Minor: row[5] || '',
          DisciplinaryAction: row[6] || '',
          Dues: row[7] || '',
          Documents: row[8] || '',
          AcademicIntegrity: row[9] || '',
          AcademicMonitoringReviewCommittee: row[10] || '',
          ProgramOfficeComments: row[11] || '',
        };
        records.push(record);
      }
      if (records.length === 0) {
        throw new Error('No valid records found after processing');
      }
      const result = await StudentCertificates.bulkCreate(records, { ignoreDuplicates: true });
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

// --- Handler: get certificates (paginated with search) ---
const getCertificates = async (req, res) => {
  try {
    const { page = 1, search = '' } = req.query;
    const limit = 100;
    const offset = (page - 1) * limit;
    const where = search ? {
      [Op.or]: [
        { Name: { [Op.like]: `%${search}%` } },
        { StudentNum: { [Op.like]: `%${search}%` } },
        // Add more fields for search if needed
      ]
    } : {};
    const certificates = await StudentCertificates.findAll({
      where,
      limit,
      offset,
      order: [['id', 'ASC']],
    });
    res.json(certificates);
  } catch (error) {
    console.error('Error fetching certificates:', error);
    res.status(500).json({ message: 'Error fetching certificates: ' + error.message });
  }
};

// --- Handler: get total count (with search) ---
const getTotalCount = async (req, res) => {
  try {
    const { search = '' } = req.query;
    const where = search ? {
      [Op.or]: [
        { Name: { [Op.like]: `%${search}%` } },
        { StudentNum: { [Op.like]: `%${search}%` } },
      ]
    } : {};
    const count = await StudentCertificates.count({ where });
    res.json({ count });
  } catch (error) {
    console.error('Error fetching count:', error);
    res.status(500).json({ message: 'Error fetching total count: ' + error.message });
  }
};

// --- Handler: trigger certificate generation (creates PDF) ---
const triggerCertificateGeneration = async (req, res) => {
  try {
    const { studentIds, semester, academicYear } = req.body;
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ message: 'Student IDs are required and must be an array' });
    }
    if (!semester || !academicYear) {
      return res.status(400).json({ message: 'Semester and AcademicYear are required' });
    }

    // Store in Redis
    await redisClient.set('cert_semester', semester);
    await redisClient.set('cert_academicYear', academicYear);

    // Retrieve from Redis (to follow instructions)
    const storedSemester = await redisClient.get('cert_semester');
    const storedAcademicYear = await redisClient.get('cert_academicYear');
    if (storedSemester !== semester || storedAcademicYear !== academicYear) {
      throw new Error('Redis storage mismatch');
    }

    const ids = studentIds.map(Number).filter(n => !isNaN(n));
    if (ids.length === 0) {
      return res.status(400).json({ message: 'All student IDs must be valid numbers' });
    }

    const students = await StudentCertificates.findAll({ where: { id: { [Op.in]: ids } } });
    if (!students.length) {
      return res.status(404).json({ message: 'No students found for those IDs' });
    }

    const studentsForPDF = students.map(s => ({
      Name: s.Name || 'N/A',
      Rank: s.Rank || 'N/A',
    }));

    // Paths
    const templatePath = '/opt/View/StudentTrackingSystem/server/controllers/Deancertificates.pdf';
    const outputDir = '/opt/View/StudentTrackingSystem/server/generated_pdfs';
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `student_certificates_${Date.now()}.pdf`);

    if (!fs.existsSync(templatePath)) {
      throw new Error('Template PDF not found');
    }

    const templateBytes = fs.readFileSync(templatePath);
    const finalDoc = await PDFDocument.create();
    const fontBytes = fs.readFileSync('/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf');

    for (const student of studentsForPDF) {
      const pdf = await PDFDocument.load(templateBytes);
      pdf.registerFontkit(fontkit); // Register fontkit on the instance
      const timesNewRomanFont = await pdf.embedFont(fontBytes);
      const form = pdf.getForm();
      const page = pdf.getPages()[0];

      const fields = [
        { label: 'Name', value: student.Name },
        { label: 'Rank', value: student.Rank },
        { label: 'Semester', value: storedSemester },
        { label: 'AcademicYear', value: storedAcademicYear }
      ];

      for (const fieldInfo of fields) {
        try {
          const field = form.getTextField(fieldInfo.label);
          field.setText(fieldInfo.value);
          field.setFontSize(28);
          field.updateAppearances(timesNewRomanFont);
        } catch (e) {
          console.warn(`Field ${fieldInfo.label} not found or error:`, e);
        }
      }

      form.flatten();
      const [copiedPage] = await finalDoc.copyPages(pdf, [0]);
      finalDoc.addPage(copiedPage);
    }

    const pdfBytes = await finalDoc.save();
    fs.writeFileSync(outputPath, pdfBytes);
    console.log(`PDF saved to ${outputPath}`);

    const pdfUrl = `/generated_pdfs/${path.basename(outputPath)}`;
    res.json({ message: 'Certificates generated successfully', path: pdfUrl });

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
  getTotalCount
};
