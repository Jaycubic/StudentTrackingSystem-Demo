const express = require('express');
const cors = require('cors');
const bodyParser = require("body-parser");
const cron = require("node-cron");
require('dotenv').config();
const https = require('https');
const fs = require('fs');

// Import database connection
const sequelize = require("./config/database.js");

// Import cron functions
const { cacheInOutData } = require("./service/cronInOut");
const cacheGenderBatchData = require("./service/cronGenderBatch");
const startCityRCCron = require("./service/cronCityRC");
const startStudentDetailsCron = require("./service/cronStudentDetails");

// Import your Socket setup
const { setupSocket } = require('./socket');  // adjust path if needed

const EmployeeRoute = require("./routes/employeeRoutes.js");
const authRoutes = require('./routes/authRoutes');
const roleRoutes = require('./routes/roleRoutes');
const userRoutes = require('./routes/userRoutes');
const StudentRoute = require("./routes/studentRoutes.js");
const departmentRoutes = require("./routes/departmentRoutes.js");
const locationRoutes = require("./routes/locationRoutes.js");
const organizationRoutes = require("./routes/organizationRoutes.js");
const pdfRoute = require("./routes/pdfRoutes.js");

const app = express();

// Load SSL certificates (same paths as frontend)
const sslOptions = {
  cert: fs.readFileSync('/opt/View/sslcertificates/studenttracking.crt'),
  ca: fs.readFileSync('/opt/View/sslcertificates/ca_bundle.crt'),
  key: fs.readFileSync('/opt/View/sslcertificates/studenttracking.key'),
};

// Create HTTPS server and bind Socket.IO
const server = https.createServer(sslOptions, app);
const io = setupSocket(server);

// Middleware
app.use(cors());
app.use(express.json());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/users', userRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/locations',locationRoutes);
app.use('/api/organizations', organizationRoutes); 
app.use("/students", StudentRoute);
app.use("/generate", pdfRoute);
app.use(EmployeeRoute);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Something went wrong!' });
});

// Default route
app.get("/", (req, res) => {
  res.send("Hello World");
});

// Start unified cron job for cacheInOutData and cacheGenderBatchData
console.log('Starting unified cron job: Caching IN-OUT and gender/batch data every 10 seconds.');
cron.schedule('*/10 * * * * *', async () => {
  cacheInOutData();
  const updatedData = await cacheGenderBatchData();
  if (updatedData) {
    io.emit("updateData", updatedData);
  }
});
cacheInOutData(); // Run immediately on start
cacheGenderBatchData().then((updatedData) => {
  if (updatedData) {
    io.emit("updateData", updatedData);
  }
}); // Run immediately on start

// Start other cron jobs
startCityRCCron(io);
startStudentDetailsCron(io);

let _server; // will hold our running server

// Function to start server
const startServer = async () => {
  await sequelize.sync();
  const PORT = process.env.PORT || 5173;
  _server = server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
  });
  return _server;
};

// Start server if not in test environment
if (process.env.NODE_ENV !== 'test') {
  startServer().catch(err => console.error('Server start error:', err));
}

// Export for testing
module.exports = { app, startServer };
