---
name: new-releases
description: Check the user's Spotify for new album and EP releases from artists they follow or saved, show them as a cover-art page, and add the ones they pick to a playlist (such as their "Queue" playlist) or a new one. Use when the user asks for the latest Spotify releases, what's new, new releases or new music, or to add new releases to a playlist. Always open the cover-art page in the browser pane for these requests.
---

# New releases

Run everything from the repo root. The first run with no saved session opens a browser for the Spotify login and waits; tell the user to approve it there. Later runs reuse `.cache/spotify-token.json`. `--login` forces a fresh login.

A scan takes 20 to 60 seconds. Optional flags for every mode: `--days N` (default 30, the window that counts as new) and `--include-singles`.

## Show releases (preferred)

Serve the cover-art page. It has buttons that add picked releases straight to a playlist ("Queue" is preselected when it exists) or create a new one.

1. Start it:
   - With the built-in browser pane: `preview_start` with `name: "new-releases"` (from `.claude/launch.json`). It runs `npm start -- --serve --no-open` on http://127.0.0.1:8890.
   - Otherwise: run `npm start -- --serve` in a terminal the user can see. It opens their browser. Add `--port N` if 8890 is taken.
2. Get the data for your chat summary: `curl -s http://127.0.0.1:8890/api/report`. It's the same JSON as `--json` below.
3. In chat, give a short summary: the count and one line per release (artist, title, type, date, linked to `spotify_url`). Mention `failed_artists` if there are any.
4. Tell the user to click covers to pick releases, then use the button at the bottom to add them.

If the user asks you to add releases instead of clicking:
- Picked on the page: run `window.releaseSelection()` in the page with the JavaScript tool. It returns `{ albumIds, name, releases }`.
- Named in chat: match them to `id`s in the report.

Then run the playlist command below.

Chat widgets can't show the covers because their sandbox blocks Spotify's image host. Use the page.

## JSON only

```bash
npm start --silent -- --json --html > .cache/releases.json 2> .cache/scan.log
```

- `releases[]`: `id`, `name`, `type` (album, ep, single), `artist`, `release_date`, `days_ago`, `total_tracks`, `spotify_url`, `cover_url`
- `artists_checked`: how many artists were scanned, by source
- `failed_artists`: artists whose albums could not be fetched
- `html_report`: a static copy of the page (no buttons; it shows a copyable command instead)

A non-zero exit prints `{"error": "..."}` on stdout. Details are in `.cache/scan.log`.

## Playlist commands

```bash
# Add to an existing playlist by name or id; tracks already in it are skipped
npm start --silent -- --add-to-playlist "Queue" --albums <id1,id2>

# Create a new private playlist; leave out --name to get a suggested one
npm start --silent -- --create-playlist --albums <id1,id2> --name "<name>"
```

Both print `{"playlist": {"name", "url", "tracksAdded", ...}}`. Give the user the link.

## Notes

- Never print or commit anything from `.cache/`. It holds the user's Spotify session.
- If `artists_checked.liked_tracks` is 0, Spotify's API returned no liked songs. Artists then come only from followed artists and saved albums. Mention this if the user expects artists from their liked songs.
