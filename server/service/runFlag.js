// runFlag.js
// Quick test runner for cronNightout.processFlaggedStudentsForDay
// Edit the values below to match your environment before running.

(async () => {
  try {
    // ---- BEGIN ENV CONFIG (edit these) ----
    // Redis
    process.env.REDIS_HOST = process.env.REDIS_HOST || '127.0.0.1';
    process.env.REDIS_PORT = process.env.REDIS_PORT || '6379';
    // If your redis has no password, set to empty string ''
    process.env.REDIS_PASSWORD = process.env.REDIS_PASSWORD || '';

    // Nightout window start offset (minutes from IST midnight). 330 = 05:30 IST
    process.env.NIGHTOUT_WINDOW_START_OFFSET_MINUTES = process.env.NIGHTOUT_WINDOW_START_OFFSET_MINUTES || '330';

    // Poll/update window settings
    process.env.NIGHTOUT_UPDATE_WINDOW_MINUTES = process.env.NIGHTOUT_UPDATE_WINDOW_MINUTES || '10';
    process.env.NIGHTOUT_UPDATE_POLL_SECONDS = process.env.NIGHTOUT_UPDATE_POLL_SECONDS || '30';

    // Batch size for scanning (adjust for test)
    process.env.NIGHTOUT_BATCH_SIZE = process.env.NIGHTOUT_BATCH_SIZE || '1000';

    // Cron timezone
    process.env.NODE_CRON_TZ = process.env.NODE_CRON_TZ || 'Asia/Kolkata';

    // Email (set to real values if you want the report emailed; otherwise use placeholders)
    process.env.EMAIL_USER = process.env.EMAIL_USER || 'you@example.com';
    process.env.EMAIL_PASS = process.env.EMAIL_PASS || 'your-email-password';
    process.env.SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
    process.env.SMTP_PORT = process.env.SMTP_PORT || '587';
    process.env.SMTP_SECURE = process.env.SMTP_SECURE || 'false';

    // Debug on
    process.env.DEBUG = process.env.DEBUG || '1';
    // ---- END ENV CONFIG ----

    // now require the module and run the function
    const { processFlaggedStudentsForDay } = require('./cronNightout');

    // Pass a Date (the original file ignored incoming date for the main flow,
    // but processFlaggedStudentsForDay still accepts a targetDate param in earlier versions).
    // We're calling with 2025-09-19 as in your example.
    const res = await processFlaggedStudentsForDay(new Date('2025-09-21'));

    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
  } catch (e) {
    console.error('runFlag.js error:', e);
    process.exit(1);
  }
})();
