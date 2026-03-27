# Claude Code Session 2 — Vault Pulse Sidebar UI

## Context

This is session 2 of building a custom Obsidian plugin called Vault Pulse.

**Session 1 produced:**
- `tracker.ts` — event listeners for active/reading time, word count, session tracking, links created
- `store.ts` — reads/writes `.obsidian/vault-pulse-data.json`
- `main.ts` — wires everything up, saves on unload
- Hot-reload working in dev vault

**Session 2 goal:** Build the sidebar panel that displays the stats.

---

## Sidebar spec

The sidebar should be a right-panel `ItemView` with:

### Header
- Plugin name / icon
- Three tab buttons: **Today · 7D · 30D**
- Active tab controls which time window all stats below reflect

### Active note banner
- Name of the currently open note
- Time spent on it today (active + reading)
- Word delta for this note today (e.g. `+177w`)

### Top Notes list
- Ranked by total time spent in the selected window
- Show note name + time spent + small bar indicating relative proportion
- Max 5 notes shown

### Activity chart
- Horizontal bar chart showing activity by hour of day
- X-axis: 12a → 12p → 12a
- Bar height = minutes active in that hour
- Use SVG — do not import a charting library

### Stats footer (4 tiles)
| Label | Value |
|---|---|
| WORDS | `+2,155 / -62` net `+2,093` |
| SESSIONS | `4 sessions, avg 23m` |
| LINKS CREATED | `3 links added` |
| ACTIVE TIME | `32m active · 9m reading` |

---

## Implementation notes

- Use Obsidian's built-in React (`require('react')`) — do not install a separate React
- The view should re-render when `tracker.ts` emits a data update — use Obsidian's `Events` class for this
- Style with CSS variables from Obsidian's theme system so it respects light/dark mode:
  - `--background-primary`, `--background-secondary`, `--text-normal`, `--text-muted`, `--interactive-accent`
- Do not use inline styles — create a `styles.css` file
- The sidebar should update live every 30 seconds while Obsidian is active

---

## Files to create/modify this session

- `sidebar.ts` — the `ItemView` class + React component tree
- `styles.css` — all plugin styles
- `main.ts` — register the sidebar view + ribbon icon to open it

---

## What the ribbon icon should do

- Click: toggle the sidebar panel open/closed
- Icon: use Obsidian's built-in `activity` lucide icon (`addRibbonIcon('activity', 'Vault Pulse', ...)`)
