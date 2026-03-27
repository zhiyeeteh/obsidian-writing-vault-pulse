import { App, CachedMetadata, Editor, Events, MarkdownView, Plugin, TFile } from "obsidian";
import { VaultPulseStore } from "./store";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * If the user hasn't typed within this window we classify their time as
 * "reading" (focused but passive) rather than "active" (typing).
 * Python analogy: this is just a timeout threshold in ms.
 */
const ACTIVE_THRESHOLD_MS = 60_000; // 60 seconds

/** How often we accumulate time buckets and flush to disk. */
const TICK_INTERVAL_MS = 30_000; // 30 seconds

// ---------------------------------------------------------------------------
// Tracker
// ---------------------------------------------------------------------------

/**
 * Wires up all Obsidian API event listeners and accumulates stats into
 * `store.currentSession`.
 *
 * Design note (for Python readers): in TypeScript there's no equivalent of
 * Python's `with` statement for resource cleanup. Instead, Obsidian's Plugin
 * class provides `registerEvent()` and `register()` methods — anything passed
 * to them is automatically torn down when the plugin unloads.
 */
export class VaultPulseTracker extends Events {
  private app: App;
  private store: VaultPulseStore;

  /** File path of the currently focused note. null if no markdown note is open. */
  private currentNotePath: string | null = null;

  /**
   * Unix timestamp (ms) of the most recent keystroke.
   * null means the user hasn't typed anything this session yet.
   */
  private lastTypedAt: number | null = null;

  /**
   * True when Obsidian is backgrounded or the OS window has lost focus.
   * Ticks that fire while idle are silently skipped.
   */
  private isIdle = false;

  /**
   * Word count at the time of the last editor-change event.
   * The difference from one event to the next gives us wordsAdded / wordsDeleted.
   */
  private lastWordCount = 0;

  /**
   * Maps file path → link count the last time we saw that file's metadata.
   * Lazily populated: the first observation becomes the baseline so we don't
   * count pre-existing links as "new" on startup.
   */
  private previousLinkCounts: Record<string, number> = {};

  constructor(app: App, store: VaultPulseStore) {
    super();
    this.app = app;
    this.store = store;
  }

  /** Exposed so the sidebar can read the active note without polling. */
  get currentNote(): string | null {
    return this.currentNotePath;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Attaches all event listeners to `plugin`.
   * Must be called exactly once in Plugin.onload().
   */
  register(plugin: Plugin): void {
    // ── 1. Note switching ────────────────────────────────────────────────────
    // Fires whenever the active leaf (pane) changes. We use this to update
    // currentNotePath and reset the word-count baseline for the new note.
    plugin.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.onActiveLeafChange();
      })
    );

    // ── 2. Typing detection + word-count delta ────────────────────────────────
    // Fires on every editor change (keystroke, paste, deletion, etc.).
    // The `editor` param gives us the full document text via editor.getValue().
    plugin.registerEvent(
      this.app.workspace.on("editor-change", (editor: Editor) => {
        this.onEditorChange(editor);
      })
    );

    // ── 3. Link creation detection ────────────────────────────────────────────
    // metadataCache.on('changed') fires every time a file's parsed metadata
    // changes (links, tags, frontmatter, etc.). We compare the new link count
    // to our last-seen count to detect newly added wikilinks.
    //
    // Note: the kickoff doc lists 'resolved' but that fires only once (at
    // startup, when the cache finishes its initial parse). 'changed' is the
    // correct event for ongoing detection.
    plugin.registerEvent(
      this.app.metadataCache.on(
        "changed",
        (file: TFile, _data: string, cache: CachedMetadata) => {
          this.onMetadataChanged(file, cache);
        }
      )
    );

    // ── 4. Idle detection — tab / window visibility ───────────────────────────
    // document.hidden becomes true when the user switches to another app or
    // minimises the window (similar to Python's signal.SIGSTOP concept, but
    // for browser-based apps).
    const onVisibilityChange = () => {
      this.isIdle = document.hidden;
      console.log(`[VaultPulse] ${document.hidden ? "→ idle (hidden)" : "→ active (visible)"}`);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    // plugin.register takes a cleanup callback — runs on plugin unload.
    plugin.register(() =>
      document.removeEventListener("visibilitychange", onVisibilityChange)
    );

    // window blur/focus catches OS-level switching (e.g. Cmd+Tab on macOS)
    // that doesn't change document.hidden.
    const onBlur = () => {
      this.isIdle = true;
      console.log("[VaultPulse] → idle (blur)");
    };
    const onFocus = () => {
      this.isIdle = false;
      console.log("[VaultPulse] → active (focus)");
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    plugin.register(() => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    });

    // ── 5. 30-second tick ────────────────────────────────────────────────────
    // registerInterval is Obsidian's wrapper around setInterval that
    // automatically clears the interval on plugin unload.
    plugin.registerInterval(
      window.setInterval(() => this.tick(), TICK_INTERVAL_MS)
    );

    // Initialise state for whatever note is already open
    this.onActiveLeafChange();

    console.log("[VaultPulse] Tracker registered — all listeners active.");
  }

  /**
   * Called by main.ts just before the plugin unloads.
   * The last tick already flushed to disk; at most ~30 s of data is lost if
   * the user quits Obsidian between ticks. A future improvement could do a
   * partial-tick flush here.
   */
  flush(): void {
    // Intentionally a no-op for now.
  }

  // ---------------------------------------------------------------------------
  // Event handlers (private)
  // ---------------------------------------------------------------------------

  private onActiveLeafChange(): void {
    const file = this.app.workspace.getActiveFile();
    this.currentNotePath = file?.path ?? null;

    // Snapshot the word count for the newly active note so the first
    // editor-change delta is computed correctly.
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    this.lastWordCount = view?.editor
      ? this.countWords(view.editor.getValue())
      : 0;

    console.log(`[VaultPulse] Active note: ${this.currentNotePath ?? "(none)"}`);
    // Notify sidebar immediately so the banner shows the new note name right away
    this.trigger('data-updated');
  }

  private onEditorChange(editor: Editor): void {
    const newCount = this.countWords(editor.getValue());
    const delta = newCount - this.lastWordCount;

    if (delta !== 0) {
      const session = this.store.currentSession;

      // Session-level word totals (used by the footer)
      if (delta > 0) {
        session.wordsAdded += delta;
      } else {
        session.wordsDeleted += Math.abs(delta);
      }

      // Per-note word totals (used by the active note banner)
      if (this.currentNotePath) {
        if (!session.notes[this.currentNotePath]) {
          session.notes[this.currentNotePath] = { activeMs: 0, readingMs: 0 };
        }
        const note = session.notes[this.currentNotePath];
        if (delta > 0) {
          note.wordsAdded = (note.wordsAdded ?? 0) + delta;
        } else {
          note.wordsDeleted = (note.wordsDeleted ?? 0) + Math.abs(delta);
        }
      }
    }

    this.lastWordCount = newCount;
    this.lastTypedAt = Date.now();
  }

  private onMetadataChanged(file: TFile, cache: CachedMetadata): void {
    const currentCount = cache.links?.length ?? 0;

    // First time we observe this file: use its current count as the baseline.
    // This prevents counting every link in every file as "new" on startup.
    const previousCount =
      this.previousLinkCounts[file.path] ?? currentCount;

    if (currentCount > previousCount) {
      const added = currentCount - previousCount;
      this.store.currentSession.linksCreated += added;
      console.log(`[VaultPulse] +${added} link(s) added in "${file.path}"`);
    }

    this.previousLinkCounts[file.path] = currentCount;
  }

  // ---------------------------------------------------------------------------
  // Tick
  // ---------------------------------------------------------------------------

  /**
   * Runs every 30 seconds. Adds 30 s to either the active or reading bucket
   * for the current note, then flushes to disk.
   *
   * Active:  the user typed within the last 60 s
   * Reading: focused on a note but no recent typing
   * Idle:    Obsidian is not in focus — do nothing
   */
  private tick(): void {
    if (this.isIdle || !this.currentNotePath) return;

    const isActive =
      this.lastTypedAt !== null &&
      Date.now() - this.lastTypedAt < ACTIVE_THRESHOLD_MS;

    const session = this.store.currentSession;

    // Ensure a time record exists for the current note
    if (!session.notes[this.currentNotePath]) {
      session.notes[this.currentNotePath] = { activeMs: 0, readingMs: 0 };
    }
    const noteRecord = session.notes[this.currentNotePath];

    if (isActive) {
      session.activeMinutes += TICK_INTERVAL_MS / 60_000; // adds 0.5 per tick
      noteRecord.activeMs += TICK_INTERVAL_MS;

      // Accumulate per-hour active minutes for the activity chart
      const hour = String(new Date().getHours());
      if (!session.hourlyActive) session.hourlyActive = {};
      session.hourlyActive[hour] =
        (session.hourlyActive[hour] ?? 0) + TICK_INTERVAL_MS / 60_000;
    } else {
      session.readingMinutes += TICK_INTERVAL_MS / 60_000;
      noteRecord.readingMs += TICK_INTERVAL_MS;
    }

    // Persist — fire-and-forget with error logging
    this.store
      .save()
      .catch((err) => console.error("[VaultPulse] Save error:", err));

    // Notify sidebar to re-render with fresh data
    this.trigger('data-updated');

    console.log(
      `[VaultPulse] Tick [${isActive ? "active" : "reading"}] → ${this.currentNotePath}`
    );
  }

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  /**
   * Counts words by splitting on whitespace.
   * Fast enough to call on every keystroke for typical note sizes.
   */
  private countWords(text: string): number {
    const trimmed = text.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }
}
