/**
 * Resilient Spotify API wrapper
 * Retries rate-limited (429), server (5xx) and network errors for every API call
 */

const MAX_ATTEMPTS = 6;
const MAX_RETRY_AFTER_SECONDS = 120;

// Methods that never hit the network and must not be wrapped
const LOCAL_METHODS = new Set([
  'setAccessToken', 'setRefreshToken', 'getAccessToken', 'getRefreshToken',
  'resetAccessToken', 'resetRefreshToken', 'createAuthorizeURL',
  'setCredentials', 'getCredentials', 'resetCredentials',
  'setClientId', 'setClientSecret', 'setRedirectURI',
  'getClientId', 'getClientSecret', 'getRedirectURI'
]);

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Describe an error from spotify-web-api-node, which often has an empty message
 * @param {Error} error - Error thrown by the API client
 * @returns {string} Human readable description
 */
const describeError = (error) => {
  const status = error.statusCode ? `HTTP ${error.statusCode}` : 'network error';
  const bodyMessage = error.body && error.body.error
    ? (error.body.error.message || error.body.error)
    : null;
  const detail = error.message || bodyMessage || error.code || 'no details';
  return `${status}: ${detail}`;
};

const isRetryable = (error) => {
  if (!error.statusCode) return true; // Connection reset, timeout, DNS hiccup
  return error.statusCode === 429 || error.statusCode >= 500;
};

/**
 * Wait time for a failed attempt, honouring Spotify's Retry-After header
 * @param {Error} error - Error thrown by the API client
 * @param {number} attempt - Zero-based attempt number
 * @returns {number} Milliseconds to wait
 */
const retryDelayMs = (error, attempt) => {
  if (error.statusCode === 429) {
    const header = error.headers && error.headers['retry-after'];
    const seconds = Math.min(parseInt(header, 10) || 5, MAX_RETRY_AFTER_SECONDS);
    return seconds * 1000 + 250;
  }
  return Math.min(1000 * 2 ** attempt, 15000);
};

/**
 * Wrap a SpotifyWebApi instance so every API call retries transient failures.
 * Rate limits pause all calls, not just the one that was limited.
 * @param {SpotifyWebApi} spotifyApi - API client to wrap
 * @param {Object} options
 * @param {Function} options.onRetry - Called with (methodName, error, waitMs) before each retry
 * @returns {SpotifyWebApi} Proxied API client
 */
const makeResilient = (spotifyApi, { onRetry } = {}) => {
  let pausedUntil = 0;

  const call = async (name, fn, args) => {
    for (let attempt = 0; ; attempt++) {
      const pause = pausedUntil - Date.now();
      if (pause > 0) await delay(pause);

      try {
        return await fn.apply(spotifyApi, args);
      } catch (error) {
        if (!isRetryable(error) || attempt >= MAX_ATTEMPTS - 1) {
          if (!error.message) error.message = describeError(error);
          throw error;
        }
        const waitMs = retryDelayMs(error, attempt);
        if (error.statusCode === 429) {
          pausedUntil = Math.max(pausedUntil, Date.now() + waitMs);
        }
        if (onRetry) onRetry(name, error, waitMs);
        await delay(waitMs);
      }
    }
  };

  return new Proxy(spotifyApi, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function' || typeof prop !== 'string' || LOCAL_METHODS.has(prop)) {
        return value;
      }
      return (...args) => call(prop, value, args);
    }
  });
};

module.exports = { makeResilient, describeError };
