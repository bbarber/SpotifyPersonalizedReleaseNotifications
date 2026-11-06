/**
 * Token Store Module
 * Keeps the Spotify refresh token on disk so later runs can skip the browser login
 */

const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.join(__dirname, '..', '..', '.cache');
const TOKEN_FILE = path.join(CACHE_DIR, 'spotify-token.json');

/**
 * Read the cached token
 * @returns {Object|null} { refreshToken, scopes, clientId } or null when missing or unreadable
 */
const load = () => {
  try {
    return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
  } catch {
    return null;
  }
};

/**
 * Save the token, readable by the current user only
 * @param {Object} token - { refreshToken, scopes, clientId }
 */
const save = (token) => {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(token, null, 2), { mode: 0o600 });
};

const clear = () => {
  fs.rmSync(TOKEN_FILE, { force: true });
};

module.exports = { load, save, clear, TOKEN_FILE };
