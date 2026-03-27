import React, { useEffect, useState } from "react";
import { createRoot, Root } from "react-dom/client";
import { EventRef, ItemView, WorkspaceLeaf } from "obsidian";
import { VaultPulseStore, VaultPulseData, SessionRecord, NoteTimeRecord } from "./store";
import { VaultPulseTracker } from "./tracker";
import type VaultPulsePlugin from "./main";

export const SIDEBAR_VIEW_TYPE = "vault-pulse-sidebar";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TimeWindow = "today" | "7d" | "30d";

interface AggNoteRecord {
  activeMs: number;
  readingMs: number;
  wordsAdded: number;
  wordsDeleted: number;
}

interface AggregatedStats {
  activeMinutes: number;
  readingMinutes: number;
  wordsAdded: number;
  wordsDeleted: number;
  linksCreated: number;
  sessionCount: number;
  avgSessionMinutes: number;
  notes: Record<string, AggNoteRecord>;
  hourlyActive: number[]; // index 0–23 = hours of day
}

// ---------------------------------------------------------------------------
// Data aggregation helpers
// ---------------------------------------------------------------------------

function toDateString(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Returns the earliest date string that falls inside the given window. */
function windowStart(window: TimeWindow): string {
  const d = new Date();
  if (window === "today") return toDateString(d);
  d.setDate(d.getDate() - (window === "7d" ? 6 : 29));
  return toDateString(d);
}

function aggregateSessions(data: VaultPulseData, window: TimeWindow): AggregatedStats {
  const cutoff = windowStart(window);
  const sessions = data.sessions.filter((s) => s.date >= cutoff);

  const notes: Record<string, AggNoteRecord> = {};
  const hourlyActive = new Array<number>(24).fill(0);
  let activeMinutes = 0,
    readingMinutes = 0,
    wordsAdded = 0,
    wordsDeleted = 0,
    linksCreated = 0;

  for (const s of sessions) {
    activeMinutes += s.activeMinutes;
    readingMinutes += s.readingMinutes;
    wordsAdded += s.wordsAdded;
    wordsDeleted += s.wordsDeleted;
    linksCreated += s.linksCreated;

    for (const [path, r] of Object.entries(s.notes)) {
      if (!notes[path]) notes[path] = { activeMs: 0, readingMs: 0, wordsAdded: 0, wordsDeleted: 0 };
      notes[path].activeMs += r.activeMs;
      notes[path].readingMs += r.readingMs;
      notes[path].wordsAdded += r.wordsAdded ?? 0;
      notes[path].wordsDeleted += r.wordsDeleted ?? 0;
    }

    if (s.hourlyActive) {
      for (const [h, mins] of Object.entries(s.hourlyActive)) {
        const idx = parseInt(h);
        if (idx >= 0 && idx < 24) hourlyActive[idx] += mins;
      }
    }
  }

  const totalMinutes = activeMinutes + readingMinutes;
  const avgSessionMinutes =
    sessions.length > 0 ? Math.round(totalMinutes / sessions.length) : 0;

  return {
    activeMinutes,
    readingMinutes,
    wordsAdded,
    wordsDeleted,
    linksCreated,
    sessionCount: sessions.length,
    avgSessionMinutes,
    notes,
    hourlyActive,
  };
}

// ---------------------------------------------------------------------------
// Formatting utilities
// ---------------------------------------------------------------------------

/** e.g. 3750000 ms → "62m" or "1h 2m" */
function fmtMs(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

/** e.g. 32.5 minutes → "32m" */
function fmtMin(min: number): string {
  return fmtMs(min * 60_000);
}

/** Thousands separator: 2155 → "2,155" */
const fmtNum = (n: number) => Math.round(n).toLocaleString();

/** Strip folder path and .md extension for display */
const noteName = (path: string) =>
  path.split("/").pop()?.replace(/\.md$/, "") ?? path;

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function TabBar({ tab, onChange }: { tab: TimeWindow; onChange: (t: TimeWindow) => void }) {
  const tabs: { key: TimeWindow; label: string }[] = [
    { key: "today", label: "Today" },
    { key: "7d", label: "7D" },
    { key: "30d", label: "30D" },
  ];
  return (
    <div className="vp-tabs">
      {tabs.map(({ key, label }) => (
        <button
          key={key}
          className={`vp-tab${tab === key ? " vp-tab--active" : ""}`}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function ActiveNoteBanner({
  currentNote,
  todayNotes,
}: {
  currentNote: string | null;
  todayNotes: Record<string, AggNoteRecord>;
}) {
  if (!currentNote) {
    return (
      <div className="vp-banner">
        <span className="vp-banner-note vp-banner-note--empty">No note open</span>
      </div>
    );
  }

  const rec = todayNotes[currentNote];
  const totalMs = rec ? rec.activeMs + rec.readingMs : 0;
  const netWords = rec ? (rec.wordsAdded ?? 0) - (rec.wordsDeleted ?? 0) : 0;

  return (
    <div className="vp-banner">
      <span className="vp-banner-note">{noteName(currentNote)}</span>
      <div className="vp-banner-meta">
        <span>{totalMs > 0 ? fmtMs(totalMs) : "< 1m"} today</span>
        {netWords !== 0 && (
          <span className="vp-banner-words">
            {netWords > 0 ? "+" : ""}
            {fmtNum(netWords)}w
          </span>
        )}
      </div>
    </div>
  );
}

function TopNotesList({ notes }: { notes: Record<string, AggNoteRecord> }) {
  const sorted = Object.entries(notes)
    .map(([path, r]) => ({ path, totalMs: r.activeMs + r.readingMs }))
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 5);

  if (sorted.length === 0) {
    return <p className="vp-empty">No notes yet in this window.</p>;
  }

  const maxMs = sorted[0].totalMs;

  return (
    <ul className="vp-notes-list">
      {sorted.map(({ path, totalMs }) => {
        const pct = maxMs > 0 ? (totalMs / maxMs) * 100 : 0;
        return (
          <li key={path} className="vp-note-item">
            <div className="vp-note-meta">
              <span className="vp-note-name">{noteName(path)}</span>
              <span className="vp-note-time">{fmtMs(totalMs)}</span>
            </div>
            <div className="vp-note-bar-track">
              {/* Dynamic width via CSS custom property — the only "inline" value */}
              <div
                className="vp-note-bar"
                style={{ "--vp-bar-pct": `${pct}%` } as React.CSSProperties}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ActivityChart({ hourlyActive }: { hourlyActive: number[] }) {
  // SVG coordinate space: 240 wide (10px per hour), 48 tall for bars
  const maxVal = Math.max(...hourlyActive, 0.1); // avoid /0
  console.log("[VaultPulse] hourlyActive data:", hourlyActive, "max:", maxVal);

  return (
    <div className="vp-chart">
      <svg
        viewBox="0 0 240 48"
        preserveAspectRatio="none"
        className="vp-chart-svg"
        aria-label="Activity by hour of day"
      >
        {hourlyActive.map((val, i) => {
          // Scale to max 44px; show 2px minimum for any hour with activity
          // so the chart is never invisible when there IS data.
          const barH = val > 0 ? Math.max((val / maxVal) * 44, 2) : 0;
          return (
            <rect
              key={i}
              x={i * 10 + 0.5}
              y={48 - barH}
              width={9}
              height={barH}
              className="vp-chart-bar"
            />
          );
        })}
      </svg>
      <div className="vp-chart-labels">
        <span>12a</span>
        <span>6a</span>
        <span>12p</span>
        <span>6p</span>
        <span>12a</span>
      </div>
    </div>
  );
}

function StatsFooter({ agg }: { agg: AggregatedStats }) {
  const netWords = agg.wordsAdded - agg.wordsDeleted;

  return (
    <div className="vp-footer">
      <div className="vp-tile">
        <span className="vp-tile-label">Words</span>
        <span className="vp-tile-value">
          +{fmtNum(agg.wordsAdded)} / -{fmtNum(agg.wordsDeleted)}
        </span>
        <span className="vp-tile-sub">
          net {netWords >= 0 ? "+" : ""}
          {fmtNum(netWords)}
        </span>
      </div>

      <div className="vp-tile">
        <span className="vp-tile-label">Sessions</span>
        <span className="vp-tile-value">{agg.sessionCount}</span>
        <span className="vp-tile-sub">avg {agg.avgSessionMinutes}m</span>
      </div>

      <div className="vp-tile">
        <span className="vp-tile-label">Links added</span>
        <span className="vp-tile-value">{agg.linksCreated}</span>
      </div>

      <div className="vp-tile">
        <span className="vp-tile-label">Active time</span>
        <span className="vp-tile-value">{fmtMin(agg.activeMinutes)}</span>
        <span className="vp-tile-sub">{fmtMin(agg.readingMinutes)} reading</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Root app component
// ---------------------------------------------------------------------------

function VaultPulseApp({
  store,
  tracker,
}: {
  store: VaultPulseStore;
  tracker: VaultPulseTracker;
}) {
  const [tab, setTab] = useState<TimeWindow>("today");
  // A counter that increments on each 'data-updated' event to force re-renders.
  // (In Python terms: this is just a dirty flag that React watches.)
  const [, setTick] = useState(0);
  const [currentNote, setCurrentNote] = useState<string | null>(tracker.currentNote);

  useEffect(() => {
    const ref: EventRef = tracker.on("data-updated", () => {
      setTick((n) => n + 1);
      setCurrentNote(tracker.currentNote);
    });
    return () => {
      tracker.offref(ref);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-computed on every render (tick change or tab change).
  // The data object is mutated in place by the tracker, so we read it fresh here.
  const data = store.getData();
  const windowed = aggregateSessions(data, tab);
  const todayNotes = aggregateSessions(data, "today").notes;

  return (
    <div className="vp-root">
      <header className="vp-header">
        <span className="vp-title">Vault Pulse</span>
        <TabBar tab={tab} onChange={setTab} />
      </header>

      <ActiveNoteBanner currentNote={currentNote} todayNotes={todayNotes} />

      <section className="vp-section">
        <h3 className="vp-section-title">Top Notes</h3>
        <TopNotesList notes={windowed.notes} />
      </section>

      <section className="vp-section">
        <h3 className="vp-section-title">Activity by Hour</h3>
        <ActivityChart hourlyActive={windowed.hourlyActive} />
      </section>

      <StatsFooter agg={windowed} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// ItemView — Obsidian's container for the React tree
// ---------------------------------------------------------------------------

export class VaultPulseSidebarView extends ItemView {
  private plugin: VaultPulsePlugin;
  private root: Root | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: VaultPulsePlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return SIDEBAR_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Vault Pulse";
  }

  getIcon(): string {
    return "activity";
  }

  async onOpen(): Promise<void> {
    // contentEl is the ItemView's guaranteed content area (avoids brittle children[1] indexing).
    this.contentEl.empty();
    this.root = createRoot(this.contentEl);
    this.root.render(
      <VaultPulseApp
        store={this.plugin.store}
        tracker={this.plugin.tracker}
      />
    );
  }

  async onClose(): Promise<void> {
    this.root?.unmount();
    this.root = null;
  }
}
