// Route all /api/* requests through the existing Node HTTP application.
// Vercel invokes this handler per request; the existing app keeps its API logic.
const server = require('../server');

module.exports = (req, res) => server.emit('request', req, res);
