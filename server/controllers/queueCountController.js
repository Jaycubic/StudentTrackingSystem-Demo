const { getIo } = require('../socket');
const Queue = require("../models/Queue");
const { Sequelize, QueryTypes } = require("sequelize");
const sequelize = require("../config/database");
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

// Get queue counts by location, device, and department with status 'OFF'
const getQueueCounts = async (req, res) => {
  try {
    const cachedKey = 'queueCounts';
    const cachedData = await redisClient.get(cachedKey);
    if (cachedData) {
      console.log('Serving queueCounts from Redis cache');
      return res.json(JSON.parse(cachedData));
    }

    const counts = await sequelize.query(
      `SELECT locationName, DeviceId, Department, COUNT(DISTINCT EmployeeId) AS count
       FROM Queue
       WHERE status = 'OFF'
       GROUP BY locationName, DeviceId, Department`,
      { type: QueryTypes.SELECT }
    );

    const result = counts.reduce((acc, curr) => {
      const key = `${curr.locationName}_${curr.DeviceId}`;
      if (!acc[key]) {
        acc[key] = {
          locationName: curr.locationName,
          DeviceId: curr.DeviceId,
          departments: {}
        };
      }
      acc[key].departments[curr.Department] = parseInt(curr.count);
      return acc;
    }, {});

    const formattedResult = Object.values(result);

    await redisClient.setEx(cachedKey, 600, JSON.stringify(formattedResult));
    const io = getIo();
    io.emit('queueCountsUpdated', formattedResult);
    res.json(formattedResult);
  } catch (error) {
    console.error("Error in getQueueCounts:", error);
    res.status(500).json({ message: "Failed to fetch queue counts", error: error.message });
  }
};

// Get list of queued members for a specific location and device
const getQueueList = async (req, res) => {
  try {
    const { locationName, DeviceId, department } = req.query;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 100;
    const offset = (page - 1) * limit;

    const cachedKey = `queueList:location:${locationName}:device:${DeviceId}:department:${department || 'all'}:page:${page}`;
    const cachedData = await redisClient.get(cachedKey);
    if (cachedData) {
      console.log('Serving queueList from Redis cache');
      return res.json(JSON.parse(cachedData));
    }

    let whereClause = { locationName, DeviceId };
    if (department) {
      whereClause.Department = department;
    }

    const [queues, total] = await Promise.all([
      Queue.findAll({
        where: whereClause,
        attributes: ['EmployeeId', 'EmployeeName', 'Gender', 'Department'],
        limit,
        offset,
        raw: true,
      }),
      Queue.count({ where: whereClause })
    ]);

    if (total === 0) {
      return res.json({
        message: "No student has visited this location yet",
        data: [],
        total: 0,
        page,
        totalPages: 0
      });
    }

    const result = {
      data: queues,
      total,
      page,
      totalPages: Math.ceil(total / limit)
    };

    await redisClient.setEx(cachedKey, 600, JSON.stringify(result));
    const io = getIo();
    io.emit('queueListUpdated', { locationName, DeviceId, department, page, data: result });
    res.json(result);
  } catch (error) {
    console.error("Error in getQueueList:", error);
    res.status(500).json({ message: "Failed to fetch queue list", error: error.message });
  }
};

module.exports = {
  getQueueCounts,
  getQueueList
};
