const cron = require('node-cron');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const StudentData = require('../models/StudentData');
const FlaggedStudent = require('../models/FlaggedStudent');
const redis = require('redis');
require('dotenv').config();
const logger = require('../utils/logger');

const redisClient = redis.createClient({
  url: `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT}`,
  password: process.env.REDIS_PASSWORD || undefined,
});

redisClient.on('error', (err) => logger.error('Redis Client Error:', err));
redisClient.connect();

async function flagStudents() {
  try {
    logger.info('Flagging students...');

    // Pagination settings
    const PAGE_SIZE = 100;
    const CURSOR_KEY = 'flagging_cursor'; // Redis key for tracking pagination cursor

    // Get current cursor from Redis (start from 0 if not set)
    let offset = parseInt(await redisClient.get(CURSOR_KEY)) || 0;

    let students;
    do {
      students = await StudentData.findAll({
        where: {
          NoOfDays: { [Op.gte]: 3 },
          INOUT: 'IN',
          RCName: { [Op.and]: [{ [Op.ne]: '' }, { [Op.not]: null }] }, // Not empty and not null
        },
        attributes: ['StudentName', 'StudentCvueNo', 'Batch', 'RCName', 'NoOfDays'],
        limit: PAGE_SIZE,
        offset,
        raw: true,
      });

      for (const student of students) {
        // Find the most recent flagged record for this student
        const latestFlagged = await FlaggedStudent.findOne({
          where: { studentCvueNo: student.StudentCvueNo },
          order: [['createdAt', 'DESC']],
        });

        if (latestFlagged && latestFlagged.status === 1) {
          // Update existing unresolved flag
          latestFlagged.noOfDays = student.NoOfDays;
          await latestFlagged.save();
          logger.info(`Updated flagged student: ${student.StudentCvueNo} with days: ${student.NoOfDays}`);
        } else {
          // Insert new flag
          await FlaggedStudent.create({
            studentName: student.StudentName,
            studentCvueNo: student.StudentCvueNo,
            batch: student.Batch,
            rcName: student.RCName,
            noOfDays: student.NoOfDays,
            comment: null,
            status: 1,
          });
          logger.info(`Inserted new flagged student: ${student.StudentCvueNo}`);
        }
      }

      // Update cursor in Redis
      offset += students.length;
      await redisClient.set(CURSOR_KEY, offset.toString());

    } while (students.length === PAGE_SIZE);

    // Reset cursor after full scan
    await redisClient.del(CURSOR_KEY);
    logger.info('Flagging completed and cursor reset.');

  } catch (error) {
    logger.error('Error in flagStudents:', error);
  }
}

function startFlagCron() {
  logger.info('Flag cron started: Running immediately and scheduling for midnight IST.');
  flagStudents(); // Run immediately on start/restart
  cron.schedule('0 0 * * *', () => flagStudents(), {
    scheduled: true,
    timezone: 'Asia/Kolkata',
  });
}

module.exports = startFlagCron;
