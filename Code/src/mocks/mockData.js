// Code/src/mocks/mockData.js

export const mockUsers = [
  {
    id: 1,
    UserID: 1001,
    username: 'Demo Admin',
    email: 'admin@demo.com',
    role: 'Admin',
    Department: 'Administration',
    isActive: true
  },
  {
    id: 2,
    UserID: 1002,
    username: 'Demo Staff',
    email: 'staff@demo.com',
    role: 'Staff',
    Department: 'Student Affairs',
    isActive: true
  }
];

export const mockStudents = [
  {
    id: 1,
    RCName: 'Aaryashakti',
    Batch: '2023-2027',
    StudentName: 'John Doe',
    Photo: null,
    Status: 'Active',
    StudentStatus: 'On Campus',
    Gender: 'Male',
    NoOfDays: 120,
    DOB: '2005-05-15',
    EmailID: 'john.doe@flame.edu.in',
    ContactNo: 9876543210,
    HomeTown: 'Mumbai',
    House: 'House 1',
    HousingBlock: 'Block A',
    HouseCategory: 'Undergraduate',
    FatherName: 'Robert Doe',
    FatherEmailID: 'robert.doe@example.com',
    FatherMobileNo: 9876543211,
    MotherName: 'Jane Doe',
    MotherEmailID: 'jane.doe@example.com',
    MotherMobileNo: 9876543212,
    StudentCvueNo: 12345,
    INOUT: 'IN',
    LastPunchDate: new Date().toISOString()
  },
  {
    id: 2,
    RCName: 'Maitreyi',
    Batch: '2022-2026',
    StudentName: 'Alice Smith',
    Photo: null,
    Status: 'Active',
    StudentStatus: 'Off Campus',
    Gender: 'Female',
    NoOfDays: 450,
    DOB: '2004-08-20',
    EmailID: 'alice.smith@flame.edu.in',
    ContactNo: 9123456789,
    HomeTown: 'Pune',
    House: 'House 4',
    HousingBlock: 'Block B',
    HouseCategory: 'Undergraduate',
    FatherName: 'Mark Smith',
    FatherEmailID: 'mark.smith@example.com',
    FatherMobileNo: 9123456780,
    MotherName: 'Sara Smith',
    MotherEmailID: 'sara.smith@example.com',
    MotherMobileNo: 9123456781,
    StudentCvueNo: 54321,
    INOUT: 'OUT',
    LastPunchDate: new Date().toISOString()
  },
  ...Array.from({ length: 18 }, (_, i) => ({
    id: i + 3,
    RCName: i % 2 === 0 ? 'Aaryashakti' : 'Maitreyi',
    Batch: '2023-2027',
    StudentName: `Student ${i + 3}`,
    Photo: null,
    Status: 'Active',
    StudentStatus: 'On Campus',
    Gender: i % 3 === 0 ? 'Female' : 'Male',
    NoOfDays: 100 + i,
    DOB: '2005-01-01',
    EmailID: `student${i + 3}@flame.edu.in`,
    ContactNo: 9000000000 + i,
    HomeTown: 'Delhi',
    House: `House ${ (i % 5) + 1 }`,
    HousingBlock: 'Block C',
    HouseCategory: 'Undergraduate',
    FatherName: `Father ${i + 3}`,
    FatherEmailID: `father${i + 3}@example.com`,
    FatherMobileNo: 9000000000 + i,
    MotherName: `Mother ${i + 3}`,
    MotherEmailID: `mother${i + 3}@example.com`,
    MotherMobileNo: 9000000000 + i,
    StudentCvueNo: 20000 + i,
    INOUT: i % 4 === 0 ? 'OUT' : 'IN',
    LastPunchDate: new Date().toISOString()
  }))
];

export const mockDashboardData = {
  totalStudents: 1500,
  rcFilledCount: 1450,
  genderBatchCount: [
    { Batch: '2023-2027', Gender: 'Male', count: 450 },
    { Batch: '2023-2027', Gender: 'Female', count: 350 },
    { Batch: '2022-2026', Gender: 'Male', count: 400 },
    { Batch: '2022-2026', Gender: 'Female', count: 300 },
  ],
  rcCount: [
    { "RC Name": 'Aaryashakti', count: 700 },
    { "RC Name": 'Maitreyi', count: 750 },
  ],
  cityCount: [
    { HomeTown: 'Mumbai', count: 300 },
    { HomeTown: 'Pune', count: 250 },
    { HomeTown: 'Delhi', count: 200 },
    { HomeTown: 'Bangalore', count: 150 },
  ],
  cityHighest: { HomeTown: 'Mumbai', count: 300 },
  inOutCount: [
    { "IN-OUT": 'IN', count: 1200 },
    { "IN-OUT": 'OUT', count: 300 },
  ],
  inOutBatchCount: [
    { Batch: '2023-2027', "IN-OUT": 'IN', count: 700 },
    { Batch: '2023-2027', "IN-OUT": 'OUT', count: 100 },
  ]
};

export const mockAuditLogs = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  action: i % 3 === 0 ? 'UPDATE' : (i % 3 === 1 ? 'ADD' : 'DELETE'),
  tableName: 'studentdata',
  recordId: 100 + i,
  details: JSON.stringify({ StudentName: { old: `Name ${i}`, new: `New Name ${i}` } }),
  performedBy: 'demo_admin',
  createdAt: new Date().toISOString()
}));

export const mockDepartments = [
  { id: 1, name: 'Administration' },
  { id: 2, name: 'Student Affairs' },
  { id: 3, name: 'Security' },
  { id: 4, name: 'Academics' }
];

export const mockRoles = [
  { id: 1, name: 'Admin', permissions: ['*'] },
  { id: 2, name: 'Staff', permissions: ['read', 'write'] }
];

export const mockNightoutLogs = Array.from({ length: 15 }, (_, i) => ({
  id: i + 1,
  StudentName: mockStudents[i % mockStudents.length].StudentName,
  Batch: mockStudents[i % mockStudents.length].Batch,
  RCName: mockStudents[i % mockStudents.length].RCName,
  Status: i % 2 === 0 ? 'Approved' : 'Pending',
  EmailStatus: i % 3 === 0 ? 'Sent' : 'Not Sent',
  NightoutDate: new Date().toISOString()
}));

export const mockCertificates = Array.from({ length: 10 }, (_, i) => ({
  id: i + 1,
  studentId: mockStudents[i % mockStudents.length].id,
  StudentName: mockStudents[i % mockStudents.length].StudentName,
  degree: i % 2 === 0 ? 'B.Tech' : 'B.Sc',
  status: 'Generated',
  createdAt: new Date().toISOString()
}));

export const mockLegalDocuments = [
  { id: 1, type: 'Privacy Policy', content: '<h1>Privacy Policy</h1><p>This is a demo privacy policy.</p>' },
  { id: 2, type: 'Terms of Service', content: '<h1>Terms of Service</h1><p>Demo terms and conditions.</p>' },
  { id: 3, type: 'User Agreement', content: '<h1>User Agreement</h1><p>Demo user agreement contents.</p>' }
];

export const mockLocations = [
  { id: 1, name: 'Main Gate', DeviceId: 'DEV001' },
  { id: 2, name: 'Hostel A', DeviceId: 'DEV002' },
  { id: 3, name: 'Library', DeviceId: 'DEV003' }
];

export const mockQueues = [
  { id: 1, studentId: 1, studentName: 'John Doe', status: 'waiting', counterId: 1, department: 'Administration', createdAt: new Date().toISOString() },
  { id: 2, studentId: 2, studentName: 'Alice Smith', status: 'active', counterId: 2, department: 'Student Affairs', createdAt: new Date().toISOString() },
  { id: 3, studentId: 3, studentName: 'Student 3', status: 'completed', counterId: 1, department: 'Administration', createdAt: new Date().toISOString() }
];
