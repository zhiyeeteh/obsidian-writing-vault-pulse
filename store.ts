import { App } from "obsidian";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Time spent on a single note within a session. */
export interface NoteTimeRecord {
  /** Milliseconds spent actively typing in this note. */
  activeMs: number;
  /** Milliseconds spent reading (focused but not typing) in this note. */
  readingMs: number;
  // Optional so existing JSON without these fields still deserialises cleanly.
  wordsAdded?: number;
  wordsDeleted?: number;
}

/**
 * One continuous Obsidian session — from plugin load to plugin unload.
 * Multiple sessions can share the same date if the user opens Obsidian
 * more than once in a day.
 */
export interface SessionRecord {
  date: string;           // "YYYY-MM-DD" in local time
  start: string;          // "HH:MM" — when the plugin loaded
  end: string;            // "HH:MM" — updated on every save
  activeMinutes: number;  // Total minutes spent actively typing this session
  readingMinutes: number; // Total minutes spent reading (focused, not typing)
  notes: Record<string, NoteTimeRecord>; // keyed by file path
  /** Minutes active broken down by hour-of-day. Key = "0"–"23". Added in session 2. */
  hourlyActive?: Record<string, number>;
  wordsAdded: number;
  wordsDeleted: number;
  linksCreated: number;
}

export interface VaultPulseData {
  sessions: SessionRecord[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DATA_PATH = ".obsidian/vault-pulse-data.json";

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export class VaultPulseStore {
  private app: App;
  private data: VaultPulseData = { sessions: [] };

  /**
   * The session record for the current plugin load.
   * Mutated directly by VaultPulseTracker on every tick / event.
   * Guaranteed to be set after `load()` resolves.
   */
  // The `!` tells TypeScript "I promise this is set before it's used"
  // (assigned inside the async `load()` method).
  currentSession!: SessionRecord;

  constructor(app: App) {
    this.app = app;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Reads the JSON file from disk (creating it if absent), then creates a
   * new session record for this plugin load.
   */
  async load(): Promise<void> {
    const adapter = this.app.vault.adapter;

    if (await adapter.exists(DATA_PATH)) {
      const raw = await adapter.read(DATA_PATH);
      try {
        this.data = JSON.parse(raw) as VaultPulseData;
      } catch {
        // Guard against a corrupt file (e.g. interrupted write)
        console.warn("[VaultPulse] Corrupt data file — starting fresh.");
        this.data = { sessions: [] };
      }
    }

    // Open a new session for this plugin load
    const now = new Date();
    this.currentSession = {
      date: this.toDateString(now),
      start: this.toTimeString(now),
      end: this.toTimeString(now),
      activeMinutes: 0,
      readingMinutes: 0,
      notes: {},
      wordsAdded: 0,
      wordsDeleted: 0,
      linksCreated: 0,
    };
    this.data.sessions.push(this.currentSession);

    // Write immediately so the file exists even if the session is very short
    await this.save();
  }

  /** Serialises the full data object to disk. Called every 30 s by the tracker. */
  async save(): Promise<void> {
    // Stamp the end time on every write so it's always close to "now"
    this.currentSession.end = this.toTimeString(new Date());
    await this.app.vault.adapter.write(
      DATA_PATH,
      JSON.stringify(this.data, null, 2)
    );
  }

  /** Returns the full dataset (used by the sidebar in session 2). */
  getData(): VaultPulseData {
    return this.data;
  }

  // ---------------------------------------------------------------------------
  // Helpers — using local time, not UTC, so dates match the user's clock
  // ---------------------------------------------------------------------------

  private toDateString(d: Date): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  private toTimeString(d: Date): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  }
}
