// app.js (Index.js)
const express = require('express');
const cors = require('cors');
const bodyParser = require("body-parser");
const http = require("http");
const cron = require("node-cron");
require('dotenv').config();

// Import database connection
const sequelize = require("./config/database.js");

// Import cron functions
const { cacheInOutData, runPythonSync } = require("./service/cronInOut");
const cacheGenderBatchData = require("./service/cronGenderBatch");
const startCityRCCron = require("./service/cronCityRC");
const startStudentDetailsCron = require("./service/cronStudentDetails");

// Import your Socket setup
const { setupSocket } = require('./socket');  // adjust path if needed

const authRoutes = require('./routes/authRoutes');
const roleRoutes = require('./routes/roleRoutes');
const userRoutes = require('./routes/userRoutes');
const StudentRoute = require("./routes/studentRoutes.js");

const app = express();

// Create HTTP server and bind Socket.IO
const server = http.createServer(app);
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
app.use("/students", StudentRoute);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Something went wrong!' });
});

// Default route
app.get("/", (req, res) => {
  res.send("Hello World");
});

// Start unified cron job for cacheInOutData, cacheGenderBatchData, and Python sync
console.log('Starting unified cron job: Caching IN-OUT, gender/batch data, and syncing student data every 10 seconds.');
cron.schedule('*/10 * * * * *', async () => {
  cacheInOutData();
  const updatedData = await cacheGenderBatchData();
  if (updatedData) {
    io.emit("updateData", updatedData);
  }
  runPythonSync();
});
cacheInOutData(); // Run immediately on start
cacheGenderBatchData().then((updatedData) => {
  if (updatedData) {
    io.emit("updateData", updatedData);
  }
}); // Run immediately on start
runPythonSync(); // Run Python script immediately on start

// Start other cron jobs
startCityRCCron(io);
startStudentDetailsCron(io);

let _server; // will hold our running server

// Function to start server
const startServer = async () => {
  await sequelize.sync();
  const PORT = process.env.PORT || 5000;
  _server = server.listen(PORT, () => {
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
