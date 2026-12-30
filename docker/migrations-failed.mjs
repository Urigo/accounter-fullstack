// Stands in for the API server when its migrations failed, and says so to whoever asks.
//
// A container that exits is started again, and with it the migration that fails. This one stays up
// and answers 500, so the release sees at once why the new version is not there, and stops.
import { createServer } from 'node:http';

const server = createServer((_request, response) => {
  response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
  response.end('migrations-failed');
});
server.listen(Number(process.env.SERVER_PORT || 4000));
process.on('SIGTERM', () => {
  server.close();
  server.closeAllConnections();
});
