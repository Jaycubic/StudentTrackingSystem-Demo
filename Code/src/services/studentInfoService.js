import { mockStudents } from '../mocks/mockData';

const studentInfoService = {
  getStudents: async (page = 1, filters = {}, sortField = '', sortDir = '') => {
    // Demo mode: filter and paginate in JS
    let students = [...mockStudents];

    // Apply filters
    if (filters.StudentName) {
      students = students.filter(s => s.StudentName.toLowerCase().includes(filters.StudentName.toLowerCase()));
    }
    if (filters.Batch) {
      students = students.filter(s => s.Batch === filters.Batch);
    }
    if (filters.RCName) {
      students = students.filter(s => s.RCName === filters.RCName);
    }

    // Apply sorting
    if (sortField) {
      students.sort((a, b) => {
        const valA = a[sortField];
        const valB = b[sortField];
        if (valA < valB) return sortDir === 'asc' ? -1 : 1;
        if (valA > valB) return sortDir === 'asc' ? 1 : -1;
        return 0;
      });
    }

    const limit = 10;
    const startIndex = (page - 1) * limit;
    const paginatedStudents = students.slice(startIndex, startIndex + limit);

    return {
      students: paginatedStudents,
      total: students.length,
      pages: Math.ceil(students.length / limit)
    };
  },

  getTotalCount: async (filters = {}) => {
    return mockStudents.length;
  },

  getUnique: async (column, filterText = '') => {
    const uniqueValues = [...new Set(mockStudents.map(s => s[column]))].filter(v => v);
    return uniqueValues.filter(v => v.toString().toLowerCase().includes(filterText.toLowerCase()));
  },

  getBatches: async () => {
    return [...new Set(mockStudents.map(s => s.Batch))].filter(v => v);
  },

  getRCNames: async () => {
    return [...new Set(mockStudents.map(s => s.RCName))].filter(v => v);
  },

  createStudent: async (studentData) => {
    // Just return success for demo
    return { message: 'Student created successfully (Demo Mode)', student: studentData };
  },

  updateStudent: async (id, updateData) => {
    // Just return success for demo
    return { message: 'Student updated successfully (Demo Mode)' };
  },

  getStudentPhoto: async (photoId) => {
    // Return a placeholder for demo
    return '/Images/placeholder.png';
  },

  uploadStudentPhoto: async (photoId, file) => {
    return { message: 'Photo uploaded successfully (Demo Mode)' };
  },
};

export default studentInfoService;