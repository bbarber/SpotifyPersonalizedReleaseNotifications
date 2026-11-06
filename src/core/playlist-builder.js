/**
 * Playlist Builder
 * Creates playlists from album ids, or adds albums to an existing playlist.
 * Used by the JSON mode and the cover-art page server.
 */

const ReleaseFilter = require('../utils/release-filter');
const PlaylistManager = require('../utils/playlist-manager');
const InteractiveSelector = require('../utils/interactive-selector');

/**
 * Fetch album details for ids, 20 at a time (Spotify's limit)
 * @param {Object} spotifyApi - Authorized API client
 * @param {Array<string>} albumIds - Spotify album ids
 * @returns {Promise<Array>} Release objects shaped like AlbumRetrieval records
 */
const fetchReleases = async (spotifyApi, albumIds) => {
  const releases = [];
  for (let i = 0; i < albumIds.length; i += 20) {
    const response = await spotifyApi.getAlbums(albumIds.slice(i, i + 20));
    response.body.albums.forEach((album, index) => {
      if (!album) {
        throw new Error(`Album not found: ${albumIds[i + index]}`);
      }
      releases.push({
        id: album.id,
        name: album.name,
        album_type: album.album_type,
        release_date: album.release_date,
        artist_name: album.artists.map(a => a.name).join(', '),
        artists: album.artists.map(a => ({ id: a.id, name: a.name }))
      });
    });
  }
  return releases;
};

/**
 * All tracks of the given albums, in album order, without duplicates
 * @param {Object} spotifyApi - Authorized API client
 * @param {Array<string>} albumIds - Spotify album ids
 * @returns {Promise<Object>} { releases, tracks }
 */
const tracksForAlbums = async (spotifyApi, albumIds) => {
  if (!albumIds || albumIds.length === 0) {
    throw new Error('No album ids given');
  }
  const releases = await fetchReleases(spotifyApi, albumIds);
  const tracks = ReleaseFilter.removeDuplicateTracks(
    await ReleaseFilter.extractAllTracksFromReleases(spotifyApi, releases)
  );
  if (tracks.length === 0) {
    throw new Error('The selected albums have no playable tracks');
  }
  return { releases, tracks };
};

const describeReleases = (releases) => releases.map(r => `${r.artist_name} – ${r.name}`);

/**
 * Playlists the user can add tracks to: their own and collaborative ones
 * @param {Object} spotifyApi - Authorized API client
 * @returns {Promise<Array>} [{ id, name, url, tracks }]
 */
const listWritablePlaylists = async (spotifyApi) => {
  const me = (await spotifyApi.getMe()).body;
  const playlists = [];
  for (let offset = 0; ; offset += 50) {
    const page = (await spotifyApi.getUserPlaylists({ limit: 50, offset })).body;
    page.items
      .filter(p => p && (p.owner.id === me.id || p.collaborative))
      .forEach(p => playlists.push({
        id: p.id,
        name: p.name,
        url: p.external_urls.spotify,
        tracks: p.tracks ? p.tracks.total : null
      }));
    if (!page.next) break;
  }
  return playlists;
};

/**
 * Find a writable playlist by id or by name (case-insensitive)
 * @param {Object} spotifyApi - Authorized API client
 * @param {string} ref - Playlist id or name
 * @returns {Promise<Object>} Playlist from listWritablePlaylists
 */
const findPlaylist = async (spotifyApi, ref) => {
  const playlists = await listWritablePlaylists(spotifyApi);
  const wanted = ref.trim().toLowerCase();
  const matches = playlists.filter(p => p.id === ref || p.name.toLowerCase() === wanted);
  if (matches.length === 0) {
    throw new Error(`No playlist you can edit is called "${ref}"`);
  }
  if (matches.length > 1) {
    throw new Error(`Several playlists are called "${ref}"; pass its id instead: ${matches.map(p => p.id).join(', ')}`);
  }
  return matches[0];
};

/**
 * Create a playlist containing every track of the given albums
 * @param {Object} spotifyApi - Authorized API client
 * @param {Array<string>} albumIds - Spotify album ids
 * @param {string} name - Playlist name; a name is suggested when empty
 * @returns {Promise<Object>} { name, id, url, tracksAdded, releases }
 */
const createPlaylistFromAlbums = async (spotifyApi, albumIds, name) => {
  const { releases, tracks } = await tracksForAlbums(spotifyApi, albumIds);

  const playlistName = name || new InteractiveSelector().suggestPlaylistName(releases);
  const result = await new PlaylistManager(spotifyApi).createCustomPlaylist(playlistName, tracks);

  return {
    name: result.playlist.name,
    id: result.playlist.id,
    url: result.playlist.external_urls.spotify,
    tracksAdded: result.tracksAdded,
    releases: describeReleases(releases)
  };
};

/**
 * Add every track of the given albums to an existing playlist, skipping
 * tracks that are already in it
 * @param {Object} spotifyApi - Authorized API client
 * @param {Array<string>} albumIds - Spotify album ids
 * @param {string} playlistRef - Playlist id or name
 * @returns {Promise<Object>} { name, id, url, tracksAdded, tracksSkipped, releases }
 */
const addAlbumsToPlaylist = async (spotifyApi, albumIds, playlistRef) => {
  const playlist = await findPlaylist(spotifyApi, playlistRef);
  const { releases, tracks } = await tracksForAlbums(spotifyApi, albumIds);

  const playlistManager = new PlaylistManager(spotifyApi);
  const existing = new Set(await playlistManager.getPlaylistTrackIds(playlist.id));
  const toAdd = tracks.filter(track => !existing.has(track.id));
  await playlistManager.addTracksToPlaylist(playlist.id, toAdd.map(track => track.uri));

  return {
    name: playlist.name,
    id: playlist.id,
    url: playlist.url,
    tracksAdded: toAdd.length,
    tracksSkipped: tracks.length - toAdd.length,
    releases: describeReleases(releases)
  };
};

module.exports = {
  createPlaylistFromAlbums,
  addAlbumsToPlaylist,
  listWritablePlaylists
};
