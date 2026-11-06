/**
 * Release Scanner
 * Collects the user's artists from every source and finds their recent releases.
 * Shared by the interactive CLI and the JSON (agent) mode.
 */

const FollowedArtists = require('../spotify/followed-artists');
const LikedArtists = require('../spotify/liked-artists');
const SavedAlbumsArtists = require('../spotify/saved-albums-artists');
const ArtistManager = require('../utils/artist-manager');
const AlbumRetrieval = require('../spotify/album-retrieval');
const ReleaseFilter = require('../utils/release-filter');

/**
 * Pick the cover image closest to the requested width
 * @param {Array} images - Spotify image objects, largest first
 * @param {number} width - Desired width in pixels
 * @returns {string|null} Image URL
 */
const pickImage = (images, width) => {
  if (!images || images.length === 0) return null;
  const sorted = images.slice().sort((a, b) => (a.width || 0) - (b.width || 0));
  const match = sorted.find(image => (image.width || 0) >= width) || sorted[sorted.length - 1];
  return match.url;
};

/**
 * Collapse albums returned for several artists (collaborations) into one entry
 * @param {Array} albums - Album records from AlbumRetrieval
 * @returns {Array} Albums with unique ids
 */
const dedupeAlbums = (albums) => {
  const byId = new Map();
  albums.forEach(album => {
    if (!byId.has(album.id)) byId.set(album.id, album);
  });
  return Array.from(byId.values());
};

/**
 * Release record returned to callers and printed in JSON mode
 * @param {Object} album - Album record from AlbumRetrieval
 * @returns {Object} Release summary
 */
const toRelease = (album) => {
  const isAlbum = album.album_type === 'album';
  const isEP = !isAlbum && ReleaseFilter.isAlbumOrEP(album);
  return {
    id: album.id,
    name: album.name,
    type: isAlbum ? 'album' : (isEP ? 'ep' : 'single'),
    artist: album.artists.map(a => a.name).join(', '),
    tracked_artist: album.artist_name,
    release_date: album.release_date,
    days_ago: ReleaseFilter.daysSinceRelease(album.release_date),
    total_tracks: album.total_tracks,
    spotify_url: album.spotify_url,
    uri: album.uri,
    cover_url: pickImage(album.images, 600),
    thumb_url: pickImage(album.images, 300)
  };
};

/**
 * Run the full scan
 * @param {Object} spotifyApi - Authorized (resilient) API client
 * @param {Object} options
 * @param {number} options.daysBack - How many days back counts as new (default 30)
 * @param {boolean} options.includeSingles - Include singles, not just albums and EPs
 * @returns {Promise<Object>} Scan results: user, artist lists, all albums, releases
 */
const scanReleases = async (spotifyApi, { daysBack = 10, includeSingles = false } = {}) => {
  const me = (await spotifyApi.getMe()).body;
  console.log(`👋 Hello, ${me.display_name || me.id}!`);

  console.log('\n--- Retrieving Followed Artists ---');
  const followedArtists = new FollowedArtists(spotifyApi);
  const followed = await followedArtists.fetchAll();

  console.log('\n--- Extracting Artists from Liked Tracks ---');
  const likedArtists = new LikedArtists(spotifyApi);
  const liked = await likedArtists.extractAll();

  console.log('\n--- Extracting Artists from Saved Albums ---');
  const savedAlbumsArtists = new SavedAlbumsArtists(spotifyApi);
  const savedAlbums = await savedAlbumsArtists.extractAll();

  const artistManager = new ArtistManager();
  const allArtists = artistManager.combineArtistSources(followed, liked, savedAlbums);

  const albumRetrieval = new AlbumRetrieval(spotifyApi);
  const allAlbums = await albumRetrieval.fetchAllArtistAlbums(allArtists);

  const recent = dedupeAlbums(allAlbums)
    .filter(album => ReleaseFilter.isRecentRelease(album, daysBack))
    .filter(album => includeSingles || ReleaseFilter.isAlbumOrEP(album))
    .sort(ReleaseFilter.sortByReleaseDate);

  return {
    user: { id: me.id, name: me.display_name || me.id },
    sources: { followed, liked, savedAlbums },
    helpers: { followedArtists, likedArtists, savedAlbumsArtists, artistManager, albumRetrieval },
    allArtists,
    allAlbums,
    failedArtists: albumRetrieval.failedArtists,
    recentAlbums: recent,
    releases: recent.map(toRelease)
  };
};

module.exports = { scanReleases, toRelease };
