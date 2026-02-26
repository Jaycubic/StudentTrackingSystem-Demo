// src/services/wellbeingService.js
import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/api/wellbeing-form';

import { mockStudents } from '../mocks/mockData';

class WellbeingService {
  async getAll() {
    return mockStudents.slice(0, 5).map(s => ({
      id: s.id,
      studentName: s.StudentName,
      wellbeingStatus: 'Good',
      lastReview: new Date().toISOString()
    }));
  }

  async getById(id) {
    const student = mockStudents.find(s => s.id === parseInt(id));
    return student ? { id: student.id, studentName: student.StudentName, status: 'Active' } : null;
  }

  async update(id, data) {
    return { success: true, message: 'Wellbeing status updated (Demo Mode)' };
  }

  async delete(id) {
    return { success: true, message: 'Record deleted (Demo Mode)' };
  }
}

export default new WellbeingService();
