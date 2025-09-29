// controllers/flaggedStudentsController.js
const { Op } = require('sequelize');
const FlaggedStudent = require('../models/FlaggedStudent');

const getFlaggedStudents = async (req, res) => {
  try {
    const { page = 1, limit = 20, rcName, batch, search, status } = req.query;
    const offset = (page - 1) * limit;
    const where = {};

    if (rcName) {
      where.rcName = { [Op.like]: `%${rcName}%` };
    }
    if (batch) {
      where.batch = { [Op.like]: `%${batch}%` };
    }
    if (status !== undefined) {
      where.status = parseInt(status);
    }
    if (search) {
      const searchInt = parseInt(search);
      if (!isNaN(searchInt)) {
        where[Op.or] = [
          { studentName: { [Op.like]: `%${search}%` } },
          { studentCvueNo: searchInt },
        ];
      } else {
        where.studentName = { [Op.like]: `%${search}%` };
      }
    }

    const flagged = await FlaggedStudent.findAll({
      where,
      limit: parseInt(limit),
      offset,
      order: [['updatedAt', 'DESC']],
    });

    const total = await FlaggedStudent.count({ where });

    res.json({ flagged, total });
  } catch (error) {
    console.error('Error fetching flagged students:', error);
    res.status(500).json({ message: 'Error fetching flagged students: ' + error.message });
  }
};

const getAllFlaggedStudents = async (req, res) => {
  try {
    const { page = 1, limit = 20, rcName, batch, search, status } = req.query;
    const offset = (page - 1) * limit;
    const where = {};

    if (rcName) {
      where.rcName = { [Op.like]: `%${rcName}%` };
    }
    if (batch) {
      where.batch = { [Op.like]: `%${batch}%` };
    }
    if (status !== undefined) {
      where.status = parseInt(status);
    }
    if (search) {
      const searchInt = parseInt(search);
      if (!isNaN(searchInt)) {
        where[Op.or] = [
          { studentName: { [Op.like]: `%${search}%` } },
          { studentCvueNo: searchInt },
        ];
      } else {
        where.studentName = { [Op.like]: `%${search}%` };
      }
    }

    const flagged = await FlaggedStudent.findAll({
      where,
      limit: parseInt(limit),
      offset,
      order: [['updatedAt', 'DESC']],
    });

    const total = await FlaggedStudent.count({ where });

    res.json({ flagged, total });
  } catch (error) {
    console.error('Error fetching all flagged students:', error);
    res.status(500).json({ message: 'Error fetching all flagged students: ' + error.message });
  }
};

const updateFlaggedStudent = async (req, res) => {
  try {
    const { id } = req.params;
    const { comment, status } = req.body;

    const flagged = await FlaggedStudent.findByPk(id);
    if (!flagged) {
      return res.status(404).json({ message: 'Flagged student not found' });
    }

    if (comment !== undefined) {
      flagged.comment = comment;
    }
    if (status !== undefined) {
      flagged.status = parseInt(status);
    }

    await flagged.save();

    let message = 'Flagged student updated successfully';
    if (flagged.status === 1 && comment) {
      message += '. Remember to unflag the student (set status to 0) if the situation has been resolved.';
    }

    res.json({ success: true, message, flagged });
  } catch (error) {
    console.error('Error updating flagged student:', error);
    res.status(500).json({ message: 'Error updating flagged student: ' + error.message });
  }
};

module.exports = {
  getFlaggedStudents,
  getAllFlaggedStudents,
  updateFlaggedStudent,
};
