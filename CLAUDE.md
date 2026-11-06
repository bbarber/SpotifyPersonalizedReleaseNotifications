# Claude Code Instructions

## Rules

Do not commit or push changes unless explicitly instructed.

## Project Overview

Spotify Personalized Release Notifications - A command-line tool that checks for new album and EP releases from artists you follow or have liked on Spotify.

## Development Commands

### Setup and Installation

```bash
npm install
```

### Running the Application

```bash
npm start                                  # interactive
npm start -- --html                        # interactive, plus the cover-art page
npm start -- --serve                       # cover-art page with add-to-playlist buttons
npm start --silent -- --json --html        # agent mode: JSON on stdout
npm start --silent -- --create-playlist --albums id1,id2 --name "Name"
npm start --silent -- --add-to-playlist "Queue" --albums id1,id2
```

## Environment Setup

1. Copy `.env.example` to `.env`
2. Add your Spotify app credentials:
   - `SPOTIFY_CLIENT_ID`
   - `SPOTIFY_CLIENT_SECRET`
   - `REDIRECT_URI=http://127.0.0.1:8888/callback`

## Project Structure

```
src/
├── index.js           # Main entry point: interactive CLI, --json and --create-playlist modes
├── auth/              # OAuth login and the saved session (.cache/spotify-token.json)
├── core/              # Release scan and playlist building shared by every mode
├── render/            # Cover-art HTML page
├── server/            # Local server for the page's playlist buttons (--serve)
├── spotify/           # Spotify API interactions (resilient-api.js retries every call)
└── utils/             # Utility functions
.claude/skills/new-releases/  # Skill for running the tool from Claude Code
```

## Key Requirements

- Node.js command-line application
- Spotify OAuth authentication
- Track both followed artists and artists from liked tracks
- Show only albums and EPs (no singles)
- Console output with: Artist, Album Name, Track Count, Spotify Link
- No data persistence beyond the saved Spotify session and generated files in `.cache/` (git-ignored)

## Spotify API Requirements

- Client ID and Client Secret from Spotify Developer Dashboard
- Required scopes: `user-follow-read`, `user-library-read`
- OAuth redirect URI: `http://127.0.0.1:8888/callback`
