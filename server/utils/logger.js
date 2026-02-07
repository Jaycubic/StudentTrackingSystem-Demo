const pino = require('pino');

// Create the logger instance
// The user requested "nice colors and proper arrangement", so we default to pino-pretty.
// We use the 'transport' option which runs pino-pretty in a worker thread, minimizing impact on the main event loop.
// To force JSON logging (e.g. for external ingestion), set LOG_JSON=true in .env

const usePretty = process.env.LOG_JSON !== 'true';

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  timestamp: pino.stdTimeFunctions.isoTime,
  transport: usePretty
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard', // e.g. 2026-02-07 19:00:00
          ignore: 'pid,hostname', // cleaner output
          singleLine: false, // set to true if you want compact logs
        },
      }
    : undefined, // undefined means default JSON output
  formatters: {
    level: (label) => {
      return { level: label.toUpperCase() };
    },
  },
});

// If using basic JSON logging (not pretty), we can use async flushing for performance.
// If using transport (pretty), buffering is handled by the transport worker.
if (!usePretty && process.env.NODE_ENV === 'production') {
  setInterval(() => {
    logger.flush();
  }, 10000).unref();
}

module.exports = logger;
