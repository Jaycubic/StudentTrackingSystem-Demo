(async () => {
  try {
    const { processFlaggedStudentsForDay } = require('./cronNightout');
    const res = await processFlaggedStudentsForDay(new Date('2025-09-19'));
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
})();
