/**
 * HTML Report
 * Renders scan results as a self-contained page with album art. Releases can be
 * picked on the page; the page then shows the command that builds the playlist,
 * and exposes window.releaseSelection() for an agent driving the browser.
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_PATH = path.join(__dirname, '..', '..', '.cache', 'new-releases.html');

const escapeForScript = (value) => JSON.stringify(value)
  .replace(/</g, '\\u003c')
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029');

/**
 * Build the page
 * @param {Object} report - Same object the JSON mode prints
 * @returns {string} HTML document
 */
const renderHtml = (report) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>New Releases</title>
<style>
  :root {
    --bg: #f6f5f2; --card: #ffffff; --text: #141414; --muted: #6b6b6b; --line: rgba(0,0,0,.08);
    --accent: #1db954; --accent-ink: #0b3d1e; --chip: rgba(0,0,0,.06); --shade: rgba(0,0,0,.55);
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #0f0f10; --card: #18181a; --text: #f2f2f2; --muted: #9a9a9a; --line: rgba(255,255,255,.08);
      --accent: #1ed760; --accent-ink: #04210f; --chip: rgba(255,255,255,.08); --shade: rgba(0,0,0,.6);
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text);
    font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif; }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 40px 24px 140px; }
  header { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 36px; }
  h1 { font-size: clamp(32px, 5vw, 52px); line-height: 1; letter-spacing: -0.03em; margin: 0 0 10px; font-weight: 800; }
  .sub { color: var(--muted); margin: 0; }
  .stats { display: flex; gap: 8px; flex-wrap: wrap; }
  .stat { background: var(--chip); border-radius: 999px; padding: 6px 12px; font-size: 13px; color: var(--muted); }
  .stat b { color: var(--text); font-weight: 600; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .12em; color: var(--muted); margin: 36px 0 14px; font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 22px; }
  .card { position: relative; cursor: pointer; border-radius: 14px; padding: 10px; background: var(--card);
    border: 1px solid var(--line); transition: transform .18s ease, border-color .18s ease; outline: none; }
  .card:hover, .card:focus-visible { transform: translateY(-3px); border-color: var(--accent); }
  .card.selected { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
  .cover { position: relative; aspect-ratio: 1; border-radius: 9px; overflow: hidden; background: var(--chip); }
  .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .check { position: absolute; top: 10px; right: 10px; width: 30px; height: 30px; border-radius: 50%;
    background: var(--shade); color: #fff; display: grid; place-items: center; font-size: 16px; font-weight: 700;
    opacity: 0; transform: scale(.8); transition: all .15s ease; }
  .card:hover .check { opacity: 1; transform: scale(1); }
  .card.selected .check { opacity: 1; transform: scale(1); background: var(--accent); color: var(--accent-ink); }
  .badge { position: absolute; left: 10px; bottom: 10px; font-size: 11px; font-weight: 700; letter-spacing: .08em;
    text-transform: uppercase; background: var(--shade); color: #fff; padding: 4px 8px; border-radius: 6px; backdrop-filter: blur(6px); }
  .title { font-weight: 700; margin: 12px 2px 2px; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .artist { color: var(--muted); margin: 0 2px; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .meta { display: flex; justify-content: space-between; align-items: center; margin: 10px 2px 2px; font-size: 12px; color: var(--muted); }
  .meta a { color: var(--accent); text-decoration: none; font-weight: 600; }
  .meta a:hover { text-decoration: underline; }
  .empty { text-align: center; padding: 80px 20px; color: var(--muted); border: 1px dashed var(--line); border-radius: 16px; }
  .empty b { display: block; color: var(--text); font-size: 20px; margin-bottom: 6px; }
  .bar { position: fixed; left: 50%; bottom: 20px; transform: translate(-50%, 140%); transition: transform .25s ease;
    width: min(760px, calc(100% - 32px)); background: var(--card); border: 1px solid var(--line); border-radius: 16px;
    padding: 14px 16px; display: grid; gap: 10px; box-shadow: 0 18px 50px rgba(0,0,0,.25); }
  .bar.show { transform: translate(-50%, 0); }
  .bar-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .bar-count { font-weight: 700; margin-right: auto; }
  .bar input { flex: 1 1 260px; min-width: 0; font: inherit; color: var(--text); background: var(--chip); border: 1px solid var(--line);
    border-radius: 10px; padding: 9px 12px; }
  .bar button { font: inherit; font-weight: 700; border: 0; border-radius: 999px; padding: 9px 16px; cursor: pointer; }
  .primary { background: var(--accent); color: var(--accent-ink); }
  .ghost { background: transparent; color: var(--muted); }
  .bar select { font: inherit; color: var(--text); background: var(--chip); border: 1px solid var(--line);
    border-radius: 10px; padding: 9px 12px; flex: 1 1 200px; min-width: 0; }
  .bar button:disabled { opacity: .5; cursor: default; }
  .status { font-size: 13px; color: var(--muted); }
  .status:empty { display: none; }
  .status a { color: var(--accent); font-weight: 600; }
  .status.error { color: #e5484d; }
  .hidden { display: none !important; }
  code { display: block; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--chip);
    padding: 8px 10px; border-radius: 8px; overflow-x: auto; white-space: nowrap; color: var(--muted); }
  @media (max-width: 520px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; } .wrap { padding: 28px 16px 160px; } }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>New releases</h1>
      <p class="sub" id="sub"></p>
    </div>
    <div class="stats" id="stats"></div>
  </header>
  <main id="main"></main>
</div>
<div class="bar" id="bar" aria-live="polite">
  <div class="bar-row">
    <span class="bar-count" id="bar-count"></span>
    <button class="ghost" id="clear" type="button">Clear</button>
  </div>
  <div class="bar-row">
    <select id="target" class="hidden" aria-label="Playlist"></select>
    <input id="name" aria-label="Playlist name" placeholder="Playlist name">
    <button class="primary hidden" id="go" type="button">Add</button>
    <button class="primary" id="copy" type="button">Copy command</button>
  </div>
  <div class="status" id="status"></div>
  <code id="cmd"></code>
</div>
<script>
const REPORT = ${escapeForScript(report)};
const selected = new Set();
const byId = new Map(REPORT.releases.map(r => [r.id, r]));
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const typeLabel = { album: 'Album', ep: 'EP', single: 'Single' };

function when(days) {
  if (days == null) return '';
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return days + ' days ago';
}
function bucket(days) {
  if (days <= 1) return 'Out now';
  if (days <= 7) return 'Past week';
  if (days <= 14) return 'Past two weeks';
  return 'Earlier';
}

const checked = REPORT.artists_checked;
$('sub').textContent = 'Last ' + REPORT.days_back + ' days for ' + REPORT.user.name + ' \\u00b7 ' +
  new Date(REPORT.generated_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const counts = REPORT.releases.reduce((acc, r) => (acc[r.type] = (acc[r.type] || 0) + 1, acc), {});
$('stats').innerHTML = [
  ['Releases', REPORT.releases.length],
  ['Albums', counts.album || 0],
  ['EPs', counts.ep || 0],
  ['Artists checked', checked.total]
].concat(REPORT.failed_artists.length ? [['Failed', REPORT.failed_artists.length]] : [])
 .map(([k, v]) => '<span class="stat"><b>' + v + '</b> ' + k + '</span>').join('');

if (REPORT.releases.length === 0) {
  $('main').innerHTML = '<div class="empty"><b>Nothing new yet</b>No albums or EPs from your artists in the last ' +
    REPORT.days_back + ' days.</div>';
} else {
  const groups = new Map();
  REPORT.releases.forEach(r => {
    const key = bucket(r.days_ago);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  });
  $('main').innerHTML = Array.from(groups, ([label, items]) =>
    '<h2>' + label + '</h2><div class="grid">' + items.map(r =>
      '<article class="card" tabindex="0" role="checkbox" aria-checked="false" data-id="' + esc(r.id) + '">' +
        '<div class="cover">' + (r.cover_url ? '<img loading="lazy" alt="" src="' + esc(r.cover_url) + '">' : '') +
          '<span class="badge">' + typeLabel[r.type] + '</span><span class="check">\\u2713</span></div>' +
        '<div class="title">' + esc(r.name) + '</div>' +
        '<div class="artist" title="' + esc(r.artist) + '">' + esc(r.artist) + '</div>' +
        '<div class="meta"><span>' + when(r.days_ago) + ' \\u00b7 ' + r.total_tracks + ' track' + (r.total_tracks === 1 ? '' : 's') + '</span>' +
          '<a href="' + esc(r.spotify_url) + '" target="_blank" rel="noopener">Play</a></div>' +
      '</article>').join('') + '</div>').join('');
}

function suggestName() {
  const picks = [...selected].map(id => byId.get(id));
  if (picks.length === 1) return picks[0].artist + ' - ' + picks[0].name;
  return new Date().toISOString().slice(0, 10) + ' New Releases';
}
let nameEdited = false;
function update() {
  document.querySelectorAll('.card').forEach(card => {
    const on = selected.has(card.dataset.id);
    card.classList.toggle('selected', on);
    card.setAttribute('aria-checked', on);
  });
  const tracks = [...selected].reduce((n, id) => n + byId.get(id).total_tracks, 0);
  $('bar').classList.toggle('show', selected.size > 0 || $('status').textContent !== '');
  $('bar-count').textContent = selected.size + ' selected \\u00b7 ' + tracks + ' tracks';
  if (!nameEdited) $('name').value = selected.size ? suggestName() : '';
  const name = $('name').value.trim().replace(/"/g, '\\\\"');
  $('cmd').textContent = 'npm start -- --create-playlist --albums ' + [...selected].join(',') + (name ? ' --name "' + name + '"' : '');
  if (REPORT.server) updateTarget();
}

const NEW_PLAYLIST = '__new__';
function updateTarget() {
  const creating = $('target').value === NEW_PLAYLIST;
  $('name').classList.toggle('hidden', !creating);
  const option = $('target').selectedOptions[0];
  $('go').textContent = creating ? 'Create playlist' : 'Add to ' + (option ? option.textContent : 'playlist');
  $('go').disabled = selected.size === 0;
}
function setStatus(html, isError) {
  $('status').innerHTML = html;
  $('status').classList.toggle('error', !!isError);
}
async function api(path, body) {
  const options = body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : {};
  const res = await fetch(path, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
async function setupServerMode() {
  ['cmd', 'copy'].forEach(id => $(id).classList.add('hidden'));
  ['target', 'go'].forEach(id => $(id).classList.remove('hidden'));
  let remembered = null;
  try { remembered = localStorage.getItem('targetPlaylist'); } catch {}
  const newOption = '<option value="' + NEW_PLAYLIST + '">New playlist\\u2026</option>';
  try {
    const playlists = await api('/api/playlists');
    $('target').innerHTML = playlists.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('') + newOption;
    const preferred = playlists.find(p => p.id === remembered)
      || playlists.find(p => p.name.toLowerCase() === 'queue')
      || playlists[0];
    $('target').value = preferred ? preferred.id : NEW_PLAYLIST;
  } catch (error) {
    $('target').innerHTML = newOption;
    setStatus('Couldn\\u2019t load your playlists: ' + esc(error.message), true);
  }
  update();
  $('target').addEventListener('change', () => {
    try { localStorage.setItem('targetPlaylist', $('target').value); } catch {}
    update();
  });
  $('go').addEventListener('click', async () => {
    const albumIds = [...selected];
    const creating = $('target').value === NEW_PLAYLIST;
    $('go').disabled = true;
    setStatus(creating ? 'Creating playlist\\u2026' : 'Adding tracks\\u2026');
    try {
      const result = creating
        ? await api('/api/playlists/create', { albumIds, name: $('name').value.trim() })
        : await api('/api/playlists/add', { albumIds, playlist: $('target').value });
      const skipped = result.tracksSkipped ? ' (' + result.tracksSkipped + ' already there)' : '';
      setStatus('Added ' + result.tracksAdded + ' track' + (result.tracksAdded === 1 ? '' : 's') + skipped +
        ' to <a href="' + esc(result.url) + '" target="_blank" rel="noopener">' + esc(result.name) + '</a>');
      if (creating) {
        const option = document.createElement('option');
        option.value = result.id;
        option.textContent = result.name;
        $('target').insertBefore(option, $('target').lastElementChild);
        $('target').value = result.id;
      }
      selected.clear();
      nameEdited = false;
    } catch (error) {
      setStatus(esc(error.message), true);
    }
    update();
  });
}
document.addEventListener('click', e => {
  if (e.target.closest('a')) return;
  const card = e.target.closest('.card');
  if (!card) return;
  const id = card.dataset.id;
  selected.has(id) ? selected.delete(id) : selected.add(id);
  update();
});
document.addEventListener('keydown', e => {
  const card = e.target.closest && e.target.closest('.card');
  if (card && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); card.click(); }
});
$('name').addEventListener('input', () => { nameEdited = true; update(); });
$('clear').addEventListener('click', () => { selected.clear(); nameEdited = false; setStatus(''); update(); });
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('cmd').textContent); $('copy').textContent = 'Copied'; }
  catch { $('copy').textContent = 'Select and copy below'; }
  setTimeout(() => { $('copy').textContent = 'Copy command'; }, 1600);
});

if (REPORT.server) setupServerMode();

window.releaseSelection = () => ({
  albumIds: [...selected],
  name: $('name').value.trim(),
  releases: [...selected].map(id => byId.get(id).artist + ' - ' + byId.get(id).name)
});
update();
</script>
</body>
</html>
`;

/**
 * Write the page to disk
 * @param {Object} report - Same object the JSON mode prints
 * @param {string} filePath - Where to write; defaults to .cache/new-releases.html
 * @returns {string} Absolute path of the written file
 */
const writeHtmlReport = (report, filePath = DEFAULT_PATH) => {
  const target = path.resolve(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, renderHtml(report));
  return target;
};

module.exports = { renderHtml, writeHtmlReport };
