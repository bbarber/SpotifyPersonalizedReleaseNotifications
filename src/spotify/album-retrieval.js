/**
 * Album Retrieval Module
 * Fetches albums and EPs for a list of artists from Spotify
 */

const cliProgress = require('cli-progress');

class AlbumRetrieval {
  constructor(spotifyApi, options = {}) {
    this.spotifyApi = spotifyApi;
    this.concurrency = options.concurrency || 4; // Artists fetched at the same time
    this.failedArtists = [];
    this.useSearchOptimization = options.useSearchOptimization === true; // Disable by default due to API issues
    this.progressBar = null; // Progress bar instance
  }

  /**
   * Check if an album is older than specified days
   * @param {string} releaseDateString - Spotify release date
   * @param {number} daysBack - Number of days to look back
   * @returns {boolean} - True if album is older than the cutoff
   */
  isOlderThanDays(releaseDateString, daysBack = 10) {
    if (!releaseDateString) return true; // Treat missing dates as old
    
    const parts = releaseDateString.split('-');
    const year = parseInt(parts[0], 10);
    const month = parts[1] ? parseInt(parts[1], 10) - 1 : 0; // JS months are 0-indexed
    const day = parts[2] ? parseInt(parts[2], 10) : 1;
    
    const releaseDate = new Date(year, month, day);
    const now = new Date();
    const cutoffDate = new Date(now.getTime() - (daysBack * 24 * 60 * 60 * 1000));
    
    return releaseDate < cutoffDate;
  }

  /**
   * Fetch recent albums using search API with tag:new filter (optimized)
   * @param {Object} artist - Artist object with id and name
   * @returns {Promise<Array>} Array of recent albums for the artist
   */
  async fetchRecentAlbumsViaSearch(artist) {
    try {
      // Try different search approaches since tag:new might have issues
      const searchQueries = [
        // Primary: tag:new filter
        `artist:"${artist.name}" tag:new`,
        // Fallback: without tag:new, just recent by default search sorting
        `artist:"${artist.name}"`
      ];

      for (const query of searchQueries) {
        try {
          // Search for albums
          const albumResponse = await this.spotifyApi.search(query, ['album'], {
            market: 'from_token',
            limit: 20 // Smaller limit since we're searching
          });

          let allAlbums = [];

          // Process album results
          if (albumResponse.body.albums && albumResponse.body.albums.items) {
            const albums = albumResponse.body.albums.items
              .filter(album => {
                // Ensure exact artist match
                return album.artists.some(a => a.id === artist.id);
              })
              .filter(album => {
                // Only include recent releases (10 days) if not using tag:new
                if (!query.includes('tag:new')) {
                  return !this.isOlderThanDays(album.release_date, 10);
                }
                return true; // tag:new already filters for recent
              })
              .map(album => ({
                id: album.id,
                name: album.name,
                album_type: album.album_type,
                total_tracks: album.total_tracks,
                release_date: album.release_date,
                release_date_precision: album.release_date_precision,
                spotify_url: album.external_urls.spotify,
                artist_id: artist.id,
                artist_name: artist.name,
                artists: album.artists.map(a => ({
                  id: a.id,
                  name: a.name
                })),
                images: album.images
              }));

            allAlbums = albums;
          }

          // If we found results or this was the tag:new query, return results
          if (allAlbums.length > 0 || query.includes('tag:new')) {
            return allAlbums;
          }

        } catch (queryError) {
          // If tag:new query fails, try the fallback
          if (query.includes('tag:new')) {
            continue;
          }
          throw queryError; // If fallback search fails, throw error
        }
      }

      return []; // No results found

    } catch (error) {
      // Silently fall back to artist albums endpoint - progress bar will show overall progress
      return this.fetchArtistAlbumsWithEarlyTermination(artist);
    }
  }

  /**
   * Map a Spotify album object to the shape used across the app
   * @param {Object} album - Spotify simplified album object
   * @param {Object} artist - Artist the album was fetched for
   * @returns {Object} Album record
   */
  toAlbumRecord(album, artist) {
    return {
      id: album.id,
      name: album.name,
      album_type: album.album_type,
      album_group: album.album_group,
      total_tracks: album.total_tracks,
      release_date: album.release_date,
      release_date_precision: album.release_date_precision,
      spotify_url: album.external_urls.spotify,
      uri: album.uri,
      artist_id: artist.id,
      artist_name: artist.name,
      artists: album.artists.map(a => ({
        id: a.id,
        name: a.name
      })),
      images: album.images
    };
  }

  /**
   * Fetch the newest albums and singles/EPs for a single artist.
   * Spotify lists an artist's albums group first, then singles, each newest
   * first. One page of 50 usually covers both groups; when the albums fill
   * the whole page, the newest singles are fetched separately.
   * @param {Object} artist - Artist object with id and name
   * @returns {Promise<Array>} Array of albums for the artist
   */
  async fetchArtistAlbumsWithEarlyTermination(artist) {
    try {
      const response = await this.spotifyApi.getArtistAlbums(artist.id, {
        include_groups: 'album,single',
        market: 'from_token',
        limit: 50
      });
      let items = response.body.items;

      const coversSingles = items.some(album => album.album_group === 'single');
      if (!coversSingles && response.body.total > items.length) {
        const singles = await this.spotifyApi.getArtistAlbums(artist.id, {
          include_groups: 'single',
          market: 'from_token',
          limit: 20
        });
        items = items.concat(singles.body.items);
      }

      return items.map(album => this.toAlbumRecord(album, artist));

    } catch (error) {
      if (error.statusCode === 404) {
        // Artist not found - return empty result silently
        return [];
      }
      throw error;
    }
  }

  /**
   * Fetch albums for a single artist (main method - uses optimized approach)
   * @param {Object} artist - Artist object with id and name
   * @returns {Promise<Array>} Array of albums for the artist
   */
  async fetchArtistAlbums(artist) {
    // Use optimization if enabled, otherwise use traditional method with early termination
    if (this.useSearchOptimization) {
      return this.fetchRecentAlbumsViaSearch(artist);
    } else {
      return this.fetchArtistAlbumsWithEarlyTermination(artist);
    }
  }

  /**
   * Fetch albums for all artists. A few artists are fetched at once; the API
   * wrapper retries failures and pauses every request when rate limited.
   * Artists that still fail are listed in this.failedArtists.
   * @param {Array} artists - Array of artist objects
   * @returns {Promise<Array>} Array of all albums from all artists
   */
  async fetchAllArtistAlbums(artists) {
    console.log('\n--- Retrieving Albums for All Artists ---');
    console.log(`📥 Fetching albums for ${artists.length} artists...`);

    const allAlbums = [];
    this.failedArtists = [];
    let processed = 0;
    let next = 0;

    this.progressBar = new cliProgress.SingleBar({
      format: '🎵 Progress |{bar}| {percentage}% | {value}/{total} artists | {status}',
      barCompleteChar: '\u2588',
      barIncompleteChar: '\u2591',
      hideCursor: true,
      barsize: 30,
      stopOnComplete: true,
      clearOnComplete: false
    });
    this.progressBar.start(artists.length, 0, { status: 'Starting...' });

    const worker = async () => {
      while (next < artists.length) {
        const artist = artists[next++];
        try {
          allAlbums.push(...await this.fetchArtistAlbums(artist));
        } catch (error) {
          this.failedArtists.push({ id: artist.id, name: artist.name, error: error.message });
        }
        processed++;
        this.progressBar.update(processed, { status: `${allAlbums.length} albums found` });
      }
    };

    await Promise.all(Array.from({ length: this.concurrency }, worker));
    this.progressBar.stop();

    console.log(`\n✅ Retrieved ${allAlbums.length} total albums from ${artists.length} artists`);
    if (this.failedArtists.length > 0) {
      console.log(`⚠️  Could not fetch albums for ${this.failedArtists.length} artist(s): ${this.failedArtists.map(a => a.name).join(', ')}`);
    }
    return allAlbums;
  }

  /**
   * Get statistics about retrieved albums
   * @param {Array} albums - Array of album objects
   * @returns {Object} Statistics object
   */
  getStatistics(albums) {
    if (!albums || albums.length === 0) {
      return {
        total: 0,
        byType: { album: 0, single: 0 },
        byYear: {},
        averageTracks: 0,
        uniqueArtists: 0
      };
    }

    const stats = {
      total: albums.length,
      byType: { album: 0, single: 0 },
      byYear: {},
      averageTracks: 0,
      uniqueArtists: new Set()
    };

    let totalTracks = 0;

    albums.forEach(album => {
      // Count by type
      stats.byType[album.album_type]++;
      
      // Count tracks
      totalTracks += album.total_tracks;
      
      // Count by year
      if (album.release_date) {
        const year = album.release_date.substring(0, 4);
        stats.byYear[year] = (stats.byYear[year] || 0) + 1;
      }
      
      // Track unique artists
      stats.uniqueArtists.add(album.artist_id);
    });

    stats.averageTracks = Math.round(totalTracks / albums.length);
    stats.uniqueArtists = stats.uniqueArtists.size;

    return stats;
  }

  /**
   * Get recent albums (last 2 years by default)
   * @param {Array} albums - Array of album objects
   * @param {number} yearsBack - Number of years to look back (default: 2)
   * @returns {Array} Recent albums
   */
  getRecentAlbums(albums, yearsBack = 2) {
    const currentYear = new Date().getFullYear();
    const cutoffYear = currentYear - yearsBack;
    
    return albums.filter(album => {
      if (!album.release_date) return false;
      const year = parseInt(album.release_date.substring(0, 4));
      return year >= cutoffYear;
    });
  }

  /**
   * Simple delay utility
   * @param {number} ms - Milliseconds to delay
   */
  delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = AlbumRetrieval;