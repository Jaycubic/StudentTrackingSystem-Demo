const { getIo } = require('../socket');
const StudentData = require("../models/StudentData");
const { Sequelize } = require("sequelize");
const redis = require('redis');
require('dotenv').config();

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => console.error('Redis Client Error:', err));
redisClient.connect();

// Get student status data
const getStudentStatusData = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const search = req.query.search || '';
    const studentStatus = req.query.studentStatus || '';
    const limit = 100;
    const offset = (page - 1) * limit;

    const cachedKey = `studentStatusData:page:${page}:search:${search}:studentStatus:${studentStatus}`;
    const cachedData = await redisClient.get(cachedKey);
    if (cachedData) {
      console.log(`Serving studentStatusData page ${page} with search "${search}" and studentStatus "${studentStatus}" from Redis cache`);
      return res.json(JSON.parse(cachedData));
    }

    let whereClause = {};
    if (search || studentStatus) {
      whereClause = {
        [Sequelize.Op.and]: [],
      };

      if (search) {
        whereClause[Sequelize.Op.and].push({
          [Sequelize.Op.or]: [
            { StudentName: { [Sequelize.Op.like]: `%${search}%` } },
            { EmailID: { [Sequelize.Op.like]: `%${search}%` } },
            { StudentCvueNo: { [Sequelize.Op.like]: `%${search}%` } },
            { RCName: { [Sequelize.Op.like]: `%${search}%` } },
            { House: { [Sequelize.Op.like]: `%${search}%` } },
            { HousingBlock: { [Sequelize.Op.like]: `%${search}%` } },
            { Status: { [Sequelize.Op.like]: `%${search}%` } },
            { StudentStatus: { [Sequelize.Op.like]: `%${search}%` } },
          ],
        });
      }

      if (studentStatus) {
        whereClause[Sequelize.Op.and].push({ StudentStatus: studentStatus });
      }
    }

    const students = await StudentData.findAll({
      attributes: [
        'StudentName',
        'EmailID',
        'StudentCvueNo',
        'RCName',
        'House',
        'HousingBlock',
        'Status',
        'StudentStatus',
        'WithDrawnDate',
        'WithDrawnReason',
        'WithDrawnComment',
      ],
      where: whereClause,
      raw: true,
      limit,
      offset,
    });

    await redisClient.setEx(cachedKey, 600, JSON.stringify(students));
    const io = getIo();
    io.emit('studentStatusDataUpdated', { page, search, studentStatus, data: students });
    res.json(students);
  } catch (error) {
    console.error('Error in getStudentStatusData:', error);
    res.status(500).json({ message: 'Failed to fetch student status data', error: error.message });
  }
};

module.exports = {
  getStudentStatusData,
};
