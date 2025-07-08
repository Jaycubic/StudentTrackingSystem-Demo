const express = require('express');
const https = require('https');
const fs = require('fs');
const path = require('path');
const app = express();

// Serve static files from the frontend 'dist' folder
app.use(express.static(path.join(__dirname, '..', 'Code', 'dist')));

// Handle all routes by serving index.html (for client-side routing)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'Code', 'dist', 'index.html'));
});

// Load SSL certificates
const sslOptions = {
  cert: fs.readFileSync('/opt/View/sslcertificates/studenttracking.crt'),
  ca: fs.readFileSync('/opt/View/sslcertificates/ca_bundle.crt'),
  key: fs.readFileSync('/opt/View/sslcertificates/studenttracking.key'),
};

const PORT = process.env.PORT || 6060;
const HOST = process.env.HOST || '0.0.0.0';

https.createServer(sslOptions, app).listen(PORT, HOST, () => {
  console.log(`Server running on https://${HOST}:${PORT}`);
});
