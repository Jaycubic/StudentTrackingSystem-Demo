// app.js (Express backend)
const express = require('express');
const cors = require('cors');
const bodyParser = require("body-parser");
const cron = require("node-cron");
require('dotenv').config();
const https = require('https');
const fs = require('fs');
const path = require('path'); 
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const logger = require('./utils/logger'); // Import logger

// Import database connection
const sequelize = require("./config/database.js");

// Import cron functions
const { cacheInOutData } = require("./service/cronInOut");
const cacheGenderBatchData = require("./service/cronGenderBatch");
const startCityRCCron = require("./service/cronCityRC");
const startStudentDetailsCron = require("./service/cronStudentDetails");
const { startNightoutCron } = require('./service/cronNightout');
const { startNightoutBackupCron } = require('./service/cronNightoutBackup');
const { startNightoutReportCleanup } = require('./service/cronNightoutReportCleanup');
const startFlagCron = require('./service/cronFlag'); 
const { startNightoutVerifierCron } = require('./service/cronNightoutVerifier');
const { startNightoutDeduplicator } = require('./service/cronNightoutDeduplicator');
const { startEmailLogDeduplicator } = require('./service/cronEmailLogDeduplicator');
const startAuditLogCleanupCron = require('./service/cronCleanupLogs');

// Import syncAttendance service
//const syncAttendance = require("./service/syncAttendance");

// Import your Socket setup
const { setupSocket } = require('./socket');

const EmployeeRoute = require("./routes/employeeRoutes.js");
const authRoutes = require('./routes/authRoutes');
const roleRoutes = require('./routes/roleRoutes');
const userRoutes = require('./routes/userRoutes');
const StudentRoute = require("./routes/studentRoutes.js");
const departmentRoutes = require("./routes/departmentRoutes.js");
const locationRoutes = require("./routes/locationRoutes.js");
const organizationRoutes = require("./routes/organizationRoutes.js");
const pdfRoute = require("./routes/pdfRoutes.js");
const queueRoutes = require("./routes/queueRoutes.js");
const queueDashboardRoutes = require('./routes/queueDashboardRoutes');
const legalRoutes = require(`./routes/LegalDocumentRoutes`);
const footerRoutes = require(`./routes/footerRoutes`);
const reportRoutes = require('./routes/reportRoutes');
const simpleAuthRoutes = require('./routes/simpleauth');
const queueCountRoutes = require('./routes/queueCountRoutes');
const nightoutRoutes = require('./routes/nightoutRoutes');
const autoNightoutRoutes = require('./routes/autoNightoutRoutes');


const app = express();

app.use(helmet());
app.use(cookieParser());

// Load SSL certificates
const sslOptions = {
  cert: fs.readFileSync('/opt/View/sslcertificates/studenttracking.crt'),
  ca: fs.readFileSync('/opt/View/sslcertificates/ca_bundle.crt'),
  key: fs.readFileSync('/opt/View/sslcertificates/studenttracking.key'),
};

// Create HTTPS server and bind Socket.IO
const server = https.createServer(sslOptions, app);
const io = setupSocket(server);

const queueDashboardController = require('./controllers/queueDashboardController');
queueDashboardController.setIo(io);

// Middleware
app.use(cors({
  origin: 'https://studenttracking.in:6060', // Allow frontend origin
  credentials: true // Allow credentials (cookies) if needed
}));
app.use(express.json());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/users', userRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/simpleauth', simpleAuthRoutes);
app.use("/students", StudentRoute);
app.use("/api/pdf", pdfRoute);
app.use("/api/footer",footerRoutes);
app.use('/api/queue-dashboard', queueDashboardRoutes);
app.use('/api/queue-count', queueCountRoutes);
app.use('/api/photo', require('./routes/photoRoutes'));
app.use('/api/nightout', nightoutRoutes);
app.use(EmployeeRoute);
app.use("/keys", require("./routes/keyRoutes"));
app.use('/api/counters', require('./routes/counterRoutes'));
app.use('/api/student-status', require('./routes/studentStatusRoutes'));
app.use('/api/activity-tracker', require('./routes/activityTrackerRoutes'));
app.use('/api/formauth', require('./routes/formauthRoutes'));
app.use('/api/settings', require('./routes/settingsRoutes'));
app.use('/api/wellbeing-form', require('./routes/wellbeingFormRoutes'));
app.use('/api/certificates', require('./routes/certificatesRoutes'));
app.use('/api/flagged-students', require('./routes/flaggedStudentsRoutes'));
app.use('/api/queues', queueRoutes);
app.use('/legal-documents', legalRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/auto-nightout', autoNightoutRoutes);
app.use('/api/audit-logs', require('./routes/auditLogRoutes'));
app.use('/api/chatbot', require('./routes/chatbot')); 
// Serve generated PDFs statically
app.use('/generated_pdfs', express.static('/opt/View/StudentTrackingSystem/server/generated_pdfs'));

// Error handling middleware
app.use((err, req, res, next) => {
  logger.error(err.stack); // Use logger
  res.status(500).json({ message: 'Something went wrong!' });
});

// Default route
app.get("/", (req, res) => {
  res.send("Hello World");
});

let _server; // will hold our running server

// Function to start server
const startServer = async () => {
  try {
    await sequelize.sync();
    logger.info('Database synced successfully.'); // Use logger

    // Now start all DB-dependent crons and initial calls (after sync)
    logger.info('Starting unified cron job: Caching IN-OUT and gender/batch data every 10 seconds.'); // Use logger
    cron.schedule('*/10 * * * * *', async () => {
      cacheInOutData();
      const updatedData = await cacheGenderBatchData();
      if (updatedData) {
        io.emit("updateData", updatedData);
      }
    });
    cacheInOutData(); // Run immediately on start
    const initialData = await cacheGenderBatchData();
    if (initialData) {
      io.emit("updateData", initialData);
    }

    // Start other cron jobs
    startCityRCCron(io);
    startStudentDetailsCron(io);
    startNightoutCron();
    startNightoutBackupCron();
    startNightoutReportCleanup();
    startFlagCron(); 
    startNightoutVerifierCron();
    startNightoutDeduplicator();
    startEmailLogDeduplicator();
    startAuditLogCleanupCron();
    startEmailLogDeduplicator().catch(e => logger.error('Failed to start EmailLog deduplicator:', e)); // Use logger

    // Cleanup old PDFs at midnight every day
    const PDF_DIR = '/opt/View/StudentTrackingSystem/server/generated_pdfs';
    cron.schedule('0 0 * * *', async () => {
      try {
        const files = await fs.promises.readdir(PDF_DIR);
        const now = new Date();
        const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const cutoffTime = todayMidnight.getTime();
        for (const file of files) {
          const filePath = path.join(PDF_DIR, file);

          const stats = await fs.promises.stat(filePath);
          if (stats.mtime.getTime() < cutoffTime) {
            await fs.promises.unlink(filePath);
            logger.info(`Deleted old PDF: ${file}`); // Use logger
          }
        }
      } catch (error) {
        logger.error('Error cleaning up PDFs:', error); // Use logger
      }
    });

    const PORT = process.env.PORT || 5173;
    _server = server.listen(PORT, '0.0.0.0', () => {
      logger.info(`Server running on port ${PORT}`); // Use logger
      // Start syncAttendance with Socket.IO
     // syncAttendance.setIo(io);
     // syncAttendance.startSyncAttendance();
    });

    logger.info('All crons and initializations started successfully.'); // Use logger
  } catch (err) {
    logger.error('Error during server startup (DB sync or crons):', err); // Use logger
    process.exit(1); // Exit if critical failure
  }
};

// Start server if not in test environment
if (process.env.NODE_ENV !== 'test') {
  startServer().catch(err => logger.error('Server start error:', err)); // Use logger
}

// Export for testing
module.exports = { app, startServer };