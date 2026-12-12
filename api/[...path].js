// Route API requests through the existing Node HTTP server.
const server = require('../server');

module.exports = (req, res) => server.emit('request', req, res);
