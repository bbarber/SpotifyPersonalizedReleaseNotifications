#!/usr/bin/env node

/**
 * Spotify Personalized Release Notifications
 * A command-line tool to check for new releases from followed artists
 *
 *   npm start                                   interactive mode
 *   npm start -- --json [--days N] [--include-singles]
 *                                               print new releases as JSON, no prompts
 *   npm start -- --create-playlist --albums id1,id2 [--name "My mix"]
 *                                               create a playlist, print the result as JSON
 *   npm start -- --add-to-playlist "Queue" --albums id1,id2
 *                                               add albums to an existing playlist, print the result as JSON
 *   npm start -- --serve [--port N] [--no-open]
 *                                               serve the cover-art page with buttons that add picks to playlists
 *   --html                                      also write a cover-art page (.cache/new-releases.html)
 *                                               and open it (interactive mode) or report its path (--json)
 *   --login                                     ignore the saved session and log in again
 */

// Spotify's API often answers a dual-stack connection attempt too slowly for
// Node's default 250ms per address family, which fails requests with ETIMEDOUT
require('net').setDefaultAutoSelectFamilyAttemptTimeout(2000);

require('dotenv').config({ quiet: true });
const { parseArgs } = require('util');
const SpotifyAuth = require('./auth/spotify-auth');
const PlaylistManager = require('./utils/playlist-manager');
const ReleaseFilter = require('./utils/release-filter');
const InteractiveSelector = require('./utils/interactive-selector');
const { scanReleases } = require('./core/release-scanner');
const { createPlaylistFromAlbums, addAlbumsToPlaylist } = require('./core/playlist-builder');
const { startReportServer } = require('./server/report-server');
const { writeHtmlReport } = require('./render/html-report');

const { values: args } = parseArgs({
  options: {
    json: { type: 'boolean', default: false },
    days: { type: 'string', default: '30' },
    'include-singles': { type: 'boolean', default: false },
    'create-playlist': { type: 'boolean', default: false },
    albums: { type: 'string' },
    name: { type: 'string' },
    html: { type: 'boolean', default: false },
    'add-to-playlist': { type: 'string' },
    serve: { type: 'boolean', default: false },
    port: { type: 'string', default: '8890' },
    'no-open': { type: 'boolean', default: false },
    login: { type: 'boolean', default: false }
  }
});

const daysBack = parseInt(args.days, 10);
const machineMode = args.json || args['create-playlist'] || args['add-to-playlist'] !== undefined;

if (machineMode) {
  // Keep stdout for the JSON result; progress messages go to stderr
  console.log = console.error;
}

const printJson = (value) => {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
};

/**
 * Summary of a scan, printed in JSON mode and rendered by the HTML report
 */
const buildReport = (scan) => ({
  generated_at: new Date().toISOString(),
  days_back: daysBack,
  include_singles: args['include-singles'],
  user: scan.user,
  artists_checked: {
    total: scan.allArtists.length,
    followed: scan.sources.followed.length,
    liked_tracks: scan.sources.liked.length,
    saved_albums: scan.sources.savedAlbums.length
  },
  failed_artists: scan.failedArtists,
  releases: scan.releases
});

/**
 * Agent-friendly mode: one JSON document on stdout, no prompts
 */
async function runMachineMode() {
  if (!process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_CLIENT_SECRET) {
    throw new Error('Missing Spotify credentials: copy .env.example to .env and add your Spotify app credentials');
  }

  const auth = new SpotifyAuth();
  const { spotifyApi } = await auth.getAuthorizedApi({ forceLogin: args.login });

  const albumIds = (args.albums || '').split(',').map(id => id.trim()).filter(Boolean);
  if (args['add-to-playlist'] !== undefined) {
    printJson({ playlist: await addAlbumsToPlaylist(spotifyApi, albumIds, args['add-to-playlist']) });
    return;
  }
  if (args['create-playlist']) {
    printJson({ playlist: await createPlaylistFromAlbums(spotifyApi, albumIds, args.name) });
    return;
  }

  const scan = await scanReleases(spotifyApi, { daysBack, includeSingles: args['include-singles'] });
  const report = buildReport(scan);
  if (args.html) {
    report.html_report = writeHtmlReport(report);
  }
  printJson(report);
}

/**
 * Scan once, then serve the cover-art page with playlist buttons until Ctrl-C
 */
async function runServeMode() {
  console.log('🎵 Spotify Release Notifications');
  const auth = new SpotifyAuth();
  const session = await auth.getAuthorizedApi({ forceLogin: args.login });
  const scan = await scanReleases(session.spotifyApi, { daysBack, includeSingles: args['include-singles'] });

  let { refreshToken, expiresAt } = session;
  const url = await startReportServer({
    report: buildReport(scan),
    spotifyApi: session.spotifyApi,
    port: parseInt(args.port, 10),
    refreshToken: async () => {
      const refreshed = await auth.refreshTokenIfNeeded(refreshToken, expiresAt);
      if (refreshed) expiresAt = refreshed.expiresAt;
    }
  });

  console.log(`\n🖼️  ${scan.releases.length} new release(s) at ${url}`);
  console.log('   Press Ctrl-C to stop.');
  if (!args['no-open']) auth.openBrowser(url);
}

async function main() {
  console.log('🎵 Spotify Release Notifications');
  console.log('Setting up...');

  // Verify environment variables
  if (!process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_CLIENT_SECRET) {
    console.error('❌ Missing Spotify credentials');
    console.error('Please copy .env.example to .env and add your Spotify app credentials');
    process.exit(1);
  }

  console.log('✅ Environment variables loaded');

  try {
    const auth = new SpotifyAuth();
    const authResult = await auth.getAuthorizedApi({ forceLogin: args.login });

    console.log('✅ Authentication successful!');
    console.log(`Token expires in ${Math.round(authResult.expiresIn / 60)} minutes`);

    const scan = await scanReleases(authResult.spotifyApi, { daysBack, includeSingles: args['include-singles'] });
    const { followedArtists, likedArtists, savedAlbumsArtists, artistManager, albumRetrieval } = scan.helpers;
    const followedArtistsList = scan.sources.followed;
    const likedArtistsList = scan.sources.liked;
    const savedAlbumArtistsList = scan.sources.savedAlbums;
    const allArtists = scan.allArtists;
    const allAlbums = scan.allAlbums;

    // Display statistics
    const followedStats = followedArtists.getStatistics(followedArtistsList);
    console.log('\n📊 Followed Artists Statistics:');
    console.log(`   Total artists: ${followedStats.total}`);
    console.log(`   Average popularity: ${followedStats.averagePopularity}/100`);
    console.log(`   Total followers: ${followedStats.totalFollowers.toLocaleString()}`);
    
    if (followedStats.topGenres.length > 0) {
      console.log('   Top genres:');
      followedStats.topGenres.forEach((genre, i) => {
        console.log(`     ${i + 1}. ${genre.genre} (${genre.count} artists)`);
      });
    }
    
    // Show sample artists
    if (followedArtistsList.length > 0) {
      console.log('\n🎤 Sample followed artists:');
      followedArtistsList.slice(0, 5).forEach(artist => {
        console.log(`   • ${artist.name} (${artist.popularity}/100 popularity)`);
      });
      
      if (followedArtistsList.length > 5) {
        console.log(`   ... and ${followedArtistsList.length - 5} more`);
      }
    }

    // Display statistics
    const likedStats = likedArtists.getStatistics(likedArtistsList);
    console.log('\n📊 Liked Artists Statistics:');
    console.log(`   Total unique artists: ${likedStats.total}`);
    console.log(`   Artists with Spotify URL: ${likedStats.withSpotifyUrl}`);
    
    if (likedStats.missingUrl > 0) {
      console.log(`   Artists missing URL: ${likedStats.missingUrl}`);
    }
    
    // Show sample artists
    if (likedArtistsList.length > 0) {
      console.log('\n🎵 Sample artists from liked tracks:');
      const sampleArtists = likedArtists.getSampleArtists(likedArtistsList, 5);
      sampleArtists.forEach(artist => {
        console.log(`   • ${artist.name}`);
      });
      
      if (likedArtistsList.length > 5) {
        console.log(`   ... and ${likedArtistsList.length - 5} more`);
      }
    }

    // Display statistics
    const savedAlbumsStats = savedAlbumsArtists.getStatistics(savedAlbumArtistsList);
    console.log('\n📊 Saved Album Artists Statistics:');
    console.log(`   Total unique artists: ${savedAlbumsStats.total}`);
    console.log(`   Artists with Spotify URL: ${savedAlbumsStats.withSpotifyUrl}`);
    
    if (savedAlbumsStats.missingUrl > 0) {
      console.log(`   Artists missing URL: ${savedAlbumsStats.missingUrl}`);
    }
    
    // Show sample artists
    if (savedAlbumArtistsList.length > 0) {
      console.log('\n💿 Sample artists from saved albums:');
      const sampleAlbumArtists = savedAlbumsArtists.getSampleArtists(savedAlbumArtistsList, 5);
      sampleAlbumArtists.forEach(artist => {
        console.log(`   • ${artist.name}`);
      });
      
      if (savedAlbumArtistsList.length > 5) {
        console.log(`   ... and ${savedAlbumArtistsList.length - 5} more`);
      }
    }
    
    // Display combined statistics
    const combinedStats = artistManager.getStatistics(allArtists);
    console.log('\n📊 Combined Artists Statistics:');
    console.log(`   Total unique artists: ${combinedStats.total}`);
    console.log(`   From followed: ${combinedStats.bySource.followed}`);
    console.log(`   From liked tracks: ${combinedStats.bySource.liked_tracks}`);
    console.log(`   From saved albums: ${combinedStats.bySource.saved_albums}`);
    console.log(`   Found in multiple sources: ${combinedStats.multipleSourceCount}`);
    
    if (combinedStats.withPopularity > 0) {
      console.log(`   With popularity data: ${combinedStats.withPopularity}/${combinedStats.total}`);
      console.log(`   Average popularity: ${combinedStats.averagePopularity}/100`);
    }

    // Show multi-source artists (high confidence)
    const multiSourceArtists = artistManager.getMultiSourceArtists(allArtists);
    if (multiSourceArtists.length > 0) {
      console.log(`\n🎯 Artists found in multiple sources (${multiSourceArtists.length}):`);
      multiSourceArtists.slice(0, 5).forEach(artist => {
        const sourcesStr = artist.sources.join(' + ');
        const popularityStr = artist.popularity ? ` (${artist.popularity}/100)` : '';
        console.log(`   • ${artist.name}${popularityStr} [${sourcesStr}]`);
      });
      
      if (multiSourceArtists.length > 5) {
        console.log(`   ... and ${multiSourceArtists.length - 5} more`);
      }
    }

    // Show sample of all artists
    console.log(`\n🎭 Sample of all tracked artists:`);
    const sampleArtists = artistManager.getSampleArtists(allArtists, 8);
    sampleArtists.forEach(artist => {
      const sourcesStr = artist.sources.join(' + ');
      const popularityStr = artist.popularity ? ` (${artist.popularity}/100)` : '';
      console.log(`   • ${artist.name}${popularityStr} [${sourcesStr}]`);
    });

    // Data validation report
    const validation = artistManager.validateArtistData(allArtists);
    console.log('\n📋 Data Quality Report:');
    console.log(`   Valid artists: ${validation.valid}/${validation.total}`);
    
    if (validation.missingSpotifyUrl > 0) {
      console.log(`   Missing Spotify URL: ${validation.missingSpotifyUrl}`);
    }
    
    if (validation.missingName > 0) {
      console.log(`   Missing name: ${validation.missingName}`);
    }
    
    if (validation.duplicateNames > 0) {
      console.log(`   Duplicate names (different artists): ${validation.duplicateNames}`);
    }

    // Display album statistics
    const albumStats = albumRetrieval.getStatistics(allAlbums);
    console.log('\n📊 Album Retrieval Statistics:');
    console.log(`   Total albums retrieved: ${albumStats.total}`);
    console.log(`   Albums: ${albumStats.byType.album}`);
    console.log(`   Singles/EPs: ${albumStats.byType.single}`);
    console.log(`   Average tracks per release: ${albumStats.averageTracks}`);
    console.log(`   Artists with releases: ${albumStats.uniqueArtists}/${allArtists.length}`);

    // Show recent activity (last 1 years)
    const recentAlbums = albumRetrieval.getRecentAlbums(allAlbums, 1);
    console.log(`\n📅 Recent Activity: ${recentAlbums.length} releases`);
    
    if (recentAlbums.length > 0) {
      // Show top years
      const yearCounts = {};
      recentAlbums.forEach(album => {
        const year = album.release_date.substring(0, 4);
        yearCounts[year] = (yearCounts[year] || 0) + 1;
      });
      
      const sortedYears = Object.entries(yearCounts)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 3);
        
      console.log('   Most active years:');
      sortedYears.forEach(([year, count]) => {
        console.log(`     ${year}: ${count} releases`);
      });

      // Show sample recent releases
      const sampleRecent = recentAlbums
        .sort((a, b) => b.release_date.localeCompare(a.release_date))
        .slice(0, 5);
        
      console.log('\n🆕 Sample recent releases:');
      // Print table header
      console.log('\n   | Type | Artist             | Album / Single Title | Release Date | Tracks |');
      console.log('   |:----:|--------------------|----------------------|--------------|:------:|');

      // Sort and display sample recent releases in the table
      sampleRecent.sort((a, b) => {
        // Keep albums before singles
        if (a.album_type === b.album_type) return 0;
        return a.album_type === 'album' ? -1 : 1;
      }).forEach(album => {
        const type = album.album_type === 'album' ? '💿' : '🎵';
        const artist = album.artist_name.padEnd(18).substring(0, 18);
        const title = album.name.padEnd(20).substring(0, 20);
        const date = album.release_date;
        const tracks = String(album.total_tracks).padStart(2);
        
        console.log(`   | ${type}   | ${artist} | ${title} | ${date}   | ${tracks}     |`);
      });
    }

    // Interactive playlist creation
    console.log('\n--- Interactive Playlist Creation ---');
    try {
      const albumsAndEPs = scan.recentAlbums;

      if (args.html) {
        const htmlPath = writeHtmlReport(buildReport(scan));
        auth.openBrowser(`file://${htmlPath}`);
      }

      if (albumsAndEPs.length === 0) {
        console.log(`📭 No recent albums or EPs found in the last ${daysBack} days.`);
        console.log('   Nothing available for playlist creation.');
      } else {
        console.log(`🔍 Found ${albumsAndEPs.length} recent albums/EPs for selection`);
        
        // Interactive release selection
        const interactiveSelector = new InteractiveSelector();
        const selectedReleases = await interactiveSelector.selectReleases(albumsAndEPs);
        
        if (selectedReleases.length === 0) {
          console.log('📝 No releases selected. Playlist creation cancelled.');
        } else {
          // Get tracks from selected releases
          console.log(`\n🎵 Extracting tracks from ${selectedReleases.length} selected release(s)...`);
          const selectedTracks = await ReleaseFilter.extractAllTracksFromReleases(
            authResult.spotifyApi, 
            selectedReleases
          );
          
          const uniqueTracks = ReleaseFilter.removeDuplicateTracks(selectedTracks);
          console.log(`📀 Found ${uniqueTracks.length} total tracks`);
          
          // Suggest playlist name
          const suggestedName = interactiveSelector.suggestPlaylistName(selectedReleases);
          const playlistName = await interactiveSelector.confirmPlaylistName(suggestedName);
          
          // Final confirmation
          const confirmed = await interactiveSelector.finalConfirmation(playlistName, selectedReleases);
          
          if (confirmed) {
            // Create the playlist
            console.log('\n🔄 Creating playlist...');
            const playlistManager = new PlaylistManager(authResult.spotifyApi);
            const playlistResult = await playlistManager.createCustomPlaylist(playlistName, uniqueTracks);
            
            // Display results
            if (playlistResult.playlist) {
              console.log(`\n✅ ${playlistResult.message}`);
              console.log(`📋 Playlist: "${playlistResult.playlist.name}"`);
              console.log(`🔗 URL: ${playlistResult.playlist.external_urls.spotify}`);
              console.log(`➕ Tracks added: ${playlistResult.tracksAdded}`);
              console.log(`📊 Total tracks in playlist: ${playlistResult.totalTracksInPlaylist}`);
            } else {
              console.log(`\n📝 ${playlistResult.message}`);
            }
          } else {
            console.log('\n❌ Playlist creation cancelled.');
          }
        }
      }

    } catch (playlistError) {
      console.error('\n❌ Playlist creation failed:', playlistError.message);
      
      // Check if it's a permissions issue
      if (playlistError.message.includes('insufficient permissions') || 
          playlistError.message.includes('scope') ||
          playlistError.message.includes('403')) {
        console.log('\n💡 This might be a permissions issue.');
        console.log('   Please re-authenticate to grant playlist creation permissions.');
      }
    }

  } catch (error) {
    console.error('❌ Authentication failed:', error.message);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Goodbye!');
  process.exit(0);
});

(machineMode ? runMachineMode() : args.serve ? runServeMode() : main()).catch(error => {
  if (machineMode) {
    printJson({ error: error.message });
  } else {
    console.error('❌ Application error:', error.message);
  }
  process.exit(1);
});
