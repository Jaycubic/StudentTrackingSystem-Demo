const pino = require('pino');
const pinoElastic = require('pino-elasticsearch');

const streams = [
  // Console output with pretty printing
  {
    level: 'info',
    stream: require('pino-pretty')({
      colorize: true,
      translateTime: 'SYS:standard',
      ignore: 'pid,hostname',
    }),
  },
];

// Elasticsearch output
try {
  const streamToElastic = pinoElastic({
    index: process.env.ELASTIC_INDEX || 'node-logs',
    node: process.env.ELASTIC_NODE || 'http://localhost:9500', // Changed to 9500 as requested
    esVersion: 7, // Default to 7, adjust if needed
    flushInterval: 500, // Faster flushing for lower latency
  });

  streams.push({
    level: 'info',
    stream: streamToElastic,
  });

  streamToElastic.on('error', (err) => {
    console.error('Pino Elasticsearch transport error:', err);
  });
} catch (err) {
  console.error('Failed to initialize Pino Elasticsearch transport:', err);
}

const logger = pino(
  {
    level: process.env.LOG_LEVEL || 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => {
        return { level: label.toUpperCase() };
      },
    },
  },
  pino.multistream(streams)
);

module.exports = logger;
