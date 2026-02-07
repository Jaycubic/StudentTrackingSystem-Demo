const pino = require('pino');

// Create the logger instance
// For maximum performance in production, we use structured JSON logging to stdout with { sync: false }
// In development, we can use pino-pretty for readability.

let logger;

if (process.env.NODE_ENV === 'production') {
  logger = pino({
    level: process.env.LOG_LEVEL || 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => {
        return { level: label.toUpperCase() };
      },
    },
  }, pino.destination({ sync: false }));
} else {
  // Development: Use pino-pretty
  // Note: For absolute best performance even in dev, pipe stdout to pino-pretty executable instead of using it in-process.
  // But for convenience here, we'll keep it as a transport target or stream.
  logger = pino({
    level: process.env.LOG_LEVEL || 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname',
      },
    },
    formatters: {
      level: (label) => {
        return { level: label.toUpperCase() };
      },
    },
  });
}

// Asynchronously flush every 10 seconds to ensure logs aren't lost if the app crashes hard
// (Only relevant for pino.destination({ sync: false }))
if (process.env.NODE_ENV === 'production') {
  setInterval(() => {
    logger.flush();
  }, 10000).unref();
}

module.exports = logger;
