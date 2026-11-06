# Spotify Personalized Release Notifications

A command-line tool that checks for new album and EP releases from artists you follow or have liked on Spotify, with interactive playlist creation.

## Features

- 🎵 **Track Multiple Sources**: Monitors followed artists, liked tracks, and saved albums
- 🎯 **Interactive Selection**: Choose which releases to add to playlists
- 📋 **Smart Playlist Creation**: Create custom playlists with selected releases

## Prerequisites

- Node.js (v14 or higher)
- A Spotify account
- A Spotify Developer Application (free to create)

## Setup

### 1. Clone and Install

```bash
git clone <repository-url>
cd SpotifyPersonalizedReleaseNotifications
npm install
```

### 2. Create Spotify Application

1. Go to [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. Log in with your Spotify account
3. Click **"Create App"**
4. Fill in the details:
   - **App name**: Your choice (e.g., "Release Notifications")
   - **App description**: Your choice
   - **Redirect URI**: `http://127.0.0.1:8888/callback`
   - **API/SDKs**: Check "Web API"
5. Click **"Save"**
6. In your app dashboard, click **"Settings"**
7. Copy your **Client ID** and **Client Secret**

### 3. Configure Environment

1. Copy the example environment file:
   ```bash
   cp .env.example .env
   ```

2. Edit the `.env` file and add your Spotify credentials:
   ```env
   SPOTIFY_CLIENT_ID=your_client_id_here
   SPOTIFY_CLIENT_SECRET=your_client_secret_here
   REDIRECT_URI=http://127.0.0.1:8888/callback
   ```

## Usage

### Running the Application

```bash
npm start
```

The first run opens your browser for the Spotify login. The session is saved in `.cache/spotify-token.json` (git-ignored), so later runs skip the browser. Add `--login` to log in again.

### Options

| Flag | What it does |
|---|---|
| `--days N` | How many days back counts as new (default 30) |
| `--include-singles` | Include singles, not just albums and EPs |
| `--serve` | Open the cover-art page with playlist buttons (see below) instead of the terminal flow |
| `--html` | Write a static cover-art page to `.cache/new-releases.html` and open it. Click covers to pick releases; the page shows the command that builds the playlist |
| `--login` | Ignore the saved session and log in again |

Pass flags after `--`, for example `npm start -- --days 30 --html`.

### Cover-art page

```bash
npm start -- --serve
```

Scans, then opens http://127.0.0.1:8890 with every new release as a cover-art card. Click covers to pick releases, choose a playlist at the bottom (your "Queue" playlist is preselected if you have one), and click **Add**. Tracks already in that playlist are skipped. Choose **New playlist…** to create one instead. Press Ctrl-C in the terminal to stop the server. `--port N` changes the port and `--no-open` skips opening the browser.

### Agent mode (JSON)

For scripts and AI agents, two non-interactive commands print JSON on stdout and progress on stderr:

```bash
# New releases, plus the cover-art page
npm start --silent -- --json --html > .cache/releases.json

# Add albums to an existing playlist (by name or id), skipping tracks already in it
npm start --silent -- --add-to-playlist "Queue" --albums 7HB1uIIDu5ws0RpzxUygfP,1pbMoqpMgCyjPefcJ9PKdq

# New playlist from album ids
npm start --silent -- --create-playlist --albums 7HB1uIIDu5ws0RpzxUygfP,1pbMoqpMgCyjPefcJ9PKdq --name "Friday mix"
```

On failure, each prints `{"error": "..."}` and exit with code 1.

### With Claude Code

The repo includes a `new-releases` skill (`.claude/skills/new-releases/`). In Claude Code, ask "what's new on my Spotify?". Claude opens the cover-art page in the app's browser pane, summarizes what's new, and can add the releases you pick to a playlist.
