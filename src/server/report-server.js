/**
 * Report Server
 * Serves the cover-art page on 127.0.0.1 with endpoints that add the picked
 * releases to a playlist, so the page can act directly instead of showing a command.
 */

const express = require('express');
const { renderHtml } = require('../render/html-report');
const {
  createPlaylistFromAlbums,
  addAlbumsToPlaylist,
  listWritablePlaylists
} = require('../core/playlist-builder');

/**
 * Start the server
 * @param {Object} options
 * @param {Object} options.report - Scan report (same shape as the JSON mode)
 * @param {Object} options.spotifyApi - Authorized API client
 * @param {Function} options.refreshToken - Refreshes the access token when it is about to expire
 * @param {number} options.port - Port to listen on
 * @returns {Promise<string>} URL of the page
 */
const startReportServer = ({ report, spotifyApi, refreshToken, port }) => {
  const app = express();

  // Only answer requests addressed to this machine, so a web page can't reach
  // the endpoints through a rebound DNS name
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  app.use((req, res, next) => {
    if (!allowedHosts.has(req.headers.host)) return res.status(403).end();
    next();
  });
  app.use(express.json());

  const page = renderHtml({ ...report, server: true });
  app.get('/', (req, res) => res.type('html').send(page));
  app.get('/api/report', (req, res) => res.json(report));

  const handle = (fn) => async (req, res) => {
    try {
      await refreshToken();
      res.json(await fn(req));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  };

  app.get('/api/playlists', handle(() => listWritablePlaylists(spotifyApi)));
  app.post('/api/playlists/add', handle(req =>
    addAlbumsToPlaylist(spotifyApi, req.body.albumIds, req.body.playlist)));
  app.post('/api/playlists/create', handle(req =>
    createPlaylistFromAlbums(spotifyApi, req.body.albumIds, req.body.name)));

  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => resolve(`http://127.0.0.1:${port}`));
    server.on('error', (err) => reject(err.code === 'EADDRINUSE'
      ? new Error(`Port ${port} is already in use. Pass --port to pick another.`)
      : err));
  });
};

module.exports = { startReportServer };
