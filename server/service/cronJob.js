const cron = require('node-cron');
const { getStudentsForPDF, generateStudentIDs } = require('./pdfController');
const StudentData = require("../models/StudentData");

// Schedule to run every day at midnight for massive batch generation
cron.schedule('0 0 * * *', async () => {
  try {
    console.log('Starting nightly PDF generation...');
    const batches = await StudentData.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('Batch')), 'Batch']],
      raw: true,
    });

    for (const { Batch } of batches) {
      const students = await getStudentsForPDF(Batch);
      if (students.length > 0) {
        const pdfPath = await generateStudentIDs(students);
        console.log(`Generated PDF for batch ${Batch} at ${pdfPath}`);
      }
    }
    console.log('Nightly PDF generation completed.');
  } catch (error) {
    console.error('Error in cron job:', error);
  }
});

// Optional: Immediate generation for testing
const runImmediateGeneration = async () => {
  try {
    const students = await getStudentsForPDF('UGLE2024'); // Example batch
    if (students.length > 0) {
      const pdfPath = await generateStudentIDs(students);
      console.log(`Immediate PDF generated at ${pdfPath}`);
    }
  } catch (error) {
    console.error('Error in immediate generation:', error);
  }
};

// Uncomment to test immediately
// runImmediateGeneration();

module.exports = { runImmediateGeneration };
