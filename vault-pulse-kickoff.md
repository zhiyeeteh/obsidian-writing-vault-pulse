# Claude Code Kickoff — Obsidian Vault Stats Plugin

## Project brief

I want to build a custom Obsidian plugin that tracks vault activity and displays it in a right sidebar panel. I saw a similar tool on X (called "Vault Pulse") but there's no public plugin — so I'm building my own from scratch.

**Working name:** Vault Pulse (or suggest something better)

---

## What it needs to track

| Stat | Description |
|---|---|
| Active vs reading time | Minutes spent actively typing vs passively reading, per session and today total |
| Per-note time breakdown | How long I've spent on each note today, shown as a ranked list in the sidebar |
| Words written / deleted (net) | Running word delta for the session (e.g. +2,155 / -62 → net +2,093) |
| Session count | How many times I've opened Obsidian today, with average session length |
| Links created | How many new wikilinks were added today |

All stats should show **today / 7d / 30d** tabs at the top, like a dashboard.

---

## My setup

- **Three vaults:** `obsidian-era` (personal journaling), `obsidian-career`, `obsidian-FYP`
- The plugin should work independently in each vault — no cross-vault data sharing needed
- Data should persist between sessions (local JSON file inside the vault's `.obsidian/` folder is fine)

---

## Technical context

- I'm coming from Python, not TypeScript — please write clean, readable TS with comments where the patterns are non-obvious. No need to over-explain basics, but do flag things that behave differently from Python.
- This is for personal use first, but I want to build it to community plugin publishing standards from the start (clean settings UI, no hardcoded paths, proper manifest)
- I'm comfortable using Claude Code, have VSCode + GitHub set up, and can run terminal commands

---

## How I want to start

Please scaffold this project using the **official Obsidian sample plugin template** as the base:
`https://github.com/obsidianmd/obsidian-sample-plugin`

Then:

1. Clone and set up the sample plugin template locally
2. Set up `esbuild` hot-reload for development (using the `obsidian-hot-reload` plugin in my dev vault)
3. Create the folder/file structure for this plugin — separate files for:
   - `tracker.ts` — all stat tracking logic (event listeners, data model)
   - `store.ts` — reading/writing the local JSON data file
   - `sidebar.ts` — the React sidebar view
   - `settings.ts` — settings tab (vault-specific config)
   - `main.ts` — plugin entry point wiring everything together
4. Start with `tracker.ts` — implement the core event listeners before touching any UI

**Start with tracking, not the sidebar.** I want the data layer solid before we render anything.

---

## Key Obsidian API surface to use

- `this.app.workspace.on('active-leaf-change')` — note switching (for per-note timing)
- `this.app.workspace.on('editor-change')` — typing detection (for active time + word count)
- `this.app.metadataCache.on('resolved')` — link graph changes (for links created)
- `this.registerInterval(window.setInterval(...))` — safe interval for idle detection
- `this.addRibbonIcon()` + `ItemView` — sidebar panel registration
- `this.addSettingTab(new SettingTab(...))` — settings UI

---

## Definition of "active" vs "reading" time

- **Active:** editor-change event fired within the last 60 seconds
- **Reading:** the note is open and focused but no typing for >60 seconds
- **Idle:** Obsidian is backgrounded or the window is not focused — don't count this at all

Use `document.addEventListener('visibilitychange')` + `window.addEventListener('blur'/'focus')` to detect idle.

---

## Data model (suggested JSON shape)

```json
{
  "sessions": [
    {
      "date": "2026-03-27",
      "start": "09:14",
      "end": "10:02",
      "activeMinutes": 32,
      "readingMinutes": 9,
      "notes": {
        "X Article 3.md": { "activeMs": 1920000, "readingMs": 540000 }
      },
      "wordsAdded": 2155,
      "wordsDeleted": 62,
      "linksCreated": 3
    }
  ]
}
```

Store this as `.obsidian/vault-pulse-data.json` inside each vault.

---

## What I do NOT want

- No external API calls — everything stays local
- No telemetry or usage tracking
- Don't build the sidebar UI yet — tracker and store first
- Don't use `moment.js` (deprecated in Obsidian) — use the native `Date` API or the built-in `window.moment` that Obsidian already bundles

---

## First session goal

By the end of this session I want:
- [ ] Project scaffolded from the sample template
- [ ] Hot-reload working in my dev vault
- [ ] `tracker.ts` implemented with all five event listeners wired up and logging to console
- [ ] `store.ts` implemented — reads/writes the JSON file correctly
- [ ] Basic `main.ts` that loads the plugin, starts tracking, and saves on unload

The sidebar can wait for session 2.
