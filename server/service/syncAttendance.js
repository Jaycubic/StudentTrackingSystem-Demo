const { Sequelize, QueryTypes } = require("sequelize");
const essl = require("../config/essl");
const PunchLog = require("../models/PunchLog");
const EmployeeStudentMaster = require("../models/EmployeeStudentMaster");
const Queue = require("../models/Queue");
const Location = require("../models/Location");

// Keep track of the last processed ID and processed IDs
let lastId = 0;
const processedIds = new Set();

// Map from device ID to location name
let deviceIdToLocationMap = {};

// Initialize Socket.IO
let io;
let isPolling = false;

const setIo = (socketIo) => {
  io = socketIo;
  console.log("Socket.IO set in syncAttendance");
};

// Function to get the current date and time (ISO string)
function getCurrentDateTime() {
  return new Date().toISOString();
}

// Function to get the ISO timestamp for exactly 1 minute ago
function getThresholdDateTime() {
  return new Date(Date.now() - 60 * 1000).toISOString();
}

// Fetch employee by code with optimized attributes
async function getEmployeeByCode(code) {
  try {
    if (!code) {
      throw new Error("Code parameter is required");
    }
    const employee = await EmployeeStudentMaster.findOne({
      where: { EmployeeCode: code },
      attributes: ["EmployeeName", "Batch", "Gender", "DOB", "Email"],
    });
    if (!employee) {
      throw new Error("Employee not found");
    }
    return employee;
  } catch (error) {
    throw new Error(`Error fetching employee ${code}: ${error.message}`);
  }
}

// Create queue entry
async function createQueue({ EmployeeId, EmployeeName, Gender, Department, Email, locationName, DeviceId, status = "WAIT" }) {
  try {
    if (!EmployeeId || !EmployeeName || !Gender || !Department || !Email || !locationName || !DeviceId) {
      throw new Error("All required fields must be provided");
    }
    const newQueue = await Queue.create({
      EmployeeId,
      EmployeeName,
      Gender,
      Department,
      Email,
      locationName,
      DeviceId,
      status,
    });
    if (io) {
      io.emit("queueUpdate", newQueue);
    }
    return newQueue;
  } catch (error) {
    throw new Error(`Error creating queue entry: ${error.message}`);
  }
}

// Initialize device map
async function initDeviceMap() {
  try {
    const locations = await Location.findAll({
      attributes: ['DeviceId', 'locationName'],
    });
    deviceIdToLocationMap = {};
    locations.forEach(loc => {
      deviceIdToLocationMap[loc.DeviceId] = loc.locationName;
    });
    console.log('Device map initialized:', deviceIdToLocationMap);
  } catch (error) {
    console.error('Error initializing device map:', error);
  }
}

// Polling function with optimized log fetching
async function pollAttendance() {
  if (isPolling) {
    console.log("Poll already in progress, skipping.");
    return;
  }
  isPolling = true;

  try {
    const deviceIds = Object.keys(deviceIdToLocationMap).map(id => parseInt(id, 10));
    if (deviceIds.length === 0) {
      console.log('No devices to poll.');
      setTimeout(pollAttendance, 100);
      return;
    }

    // Compute the 1-minute-ago threshold
    const thresholdDateTime = getThresholdDateTime();
    const thresholdMs = Date.now() - 60 * 1000;

    // Fetch *any* logs newer than lastId, but we'll client-filter before processing
    const logs = await essl.query(
      `SELECT DeviceLogId, UserId, LogDate, DeviceId
       FROM DeviceLogs1
       WHERE DeviceLogId > :lastId
         AND DeviceId IN (:deviceIds)
       ORDER BY DeviceLogId ASC;`,
      {
        replacements: { lastId, deviceIds },
        type: QueryTypes.SELECT,
      }
    );

    if (logs.length > 0) {
      // Strictly drop anything older than 60s
      const freshLogs = logs.filter(log => {
        const logMs = new Date(log.LogDate).getTime();
        if (isNaN(logMs) || logMs < thresholdMs) {
          console.warn(`🔒 Dropping old log ${log.DeviceLogId} (LogDate=${log.LogDate})`);
          return false;
        }
        return true;
      });

      if (freshLogs.length === 0) {
        console.log("🔒 All fetched logs are older than 1 minute — skipping.");
      } else {
        const promises = freshLogs.map(async (log) => {
          const { UserId, LogDate, DeviceLogId, DeviceId } = log;
          if (processedIds.has(DeviceLogId)) {
            console.log(`Skipping duplicate DeviceLogId: ${DeviceLogId}`);
            return;
          }

          const locationName = deviceIdToLocationMap[DeviceId];
          if (!locationName) {
            console.error(`Location not found for DeviceId: ${DeviceId}`);
            return;
          }

          let employee;
          try {
            employee = await getEmployeeByCode(UserId);
          } catch (error) {
            console.error(error.message);
          }

          try {
            const newPunch = await PunchLog.create({
              EmployeeCode: UserId,
              PunchTime: LogDate,
              DeviceId,
            });

            if (employee) {
              const newQueue = await createQueue({
                EmployeeId: UserId,
                EmployeeName: employee.EmployeeName,
                Gender: employee.Gender,
                Department: employee.Batch,
                Email: employee.Email,
                locationName,
                DeviceId,
                status: "WAIT",
              });
              if (io) {
                io.emit("queueUpdate", newQueue);
              }
            }

            if (io) {
              io.emit("punchUpdate", {
                EmployeeCode: UserId,
                PunchTime: LogDate,
                id: newPunch.id,
                DeviceId,
                EmployeeName: employee ? employee.EmployeeName : null,
              });
            }

            processedIds.add(DeviceLogId);
            return DeviceLogId;

          } catch (error) {
            console.error(`Error processing log ${DeviceLogId}:`, error);
          }
        });

        const results = await Promise.all(promises);
        const successfulIds = results.filter(id => id !== undefined);
        if (successfulIds.length > 0) {
          lastId = Math.max(...successfulIds);
        }
      }
    }

  } catch (error) {
    console.error("Error polling attendance:", error);
  } finally {
    isPolling = false;
    setTimeout(pollAttendance, 100);
  }
}

// Start polling after initializing device map
function startSyncAttendance() {
  initDeviceMap()
    .then(() => pollAttendance())
    .catch(error => {
      console.error('Error starting sync attendance:', error);
    });
}

// Manually trigger sync
function triggerSync() {
  pollAttendance();
}

module.exports = { startSyncAttendance, setIo, triggerSync };
