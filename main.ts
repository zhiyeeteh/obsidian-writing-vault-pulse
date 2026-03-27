import { Plugin } from "obsidian";
import { VaultPulseStore } from "./store";
import { VaultPulseTracker } from "./tracker";
import { VaultPulseSettingTab } from "./settings";
import { VaultPulseSidebarView, SIDEBAR_VIEW_TYPE } from "./sidebar";

export default class VaultPulsePlugin extends Plugin {
  // Public so VaultPulseSidebarView can access them via the plugin reference
  store!: VaultPulseStore;
  tracker!: VaultPulseTracker;

  async onload(): Promise<void> {
    this.store = new VaultPulseStore(this.app);
    await this.store.load();

    this.tracker = new VaultPulseTracker(this.app, this.store);
    this.tracker.register(this);

    // Register the sidebar view type. Obsidian calls our factory whenever it
    // needs to create (or restore) the panel — e.g. after an app restart.
    this.registerView(
      SIDEBAR_VIEW_TYPE,
      (leaf) => new VaultPulseSidebarView(leaf, this)
    );

    // Ribbon icon — click to toggle the sidebar open / closed.
    this.addRibbonIcon("activity", "Vault Pulse", () => {
      this.toggleSidebar();
    });

    this.addSettingTab(new VaultPulseSettingTab(this.app, this));

    console.log("[VaultPulse] Loaded ✓");
  }

  async onunload(): Promise<void> {
    // Detach the sidebar so it doesn't persist as an orphaned leaf
    this.app.workspace.detachLeavesOfType(SIDEBAR_VIEW_TYPE);
    this.tracker.flush();
    await this.store.save();
    console.log("[VaultPulse] Unloaded — data saved.");
  }

  private async toggleSidebar(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
    if (existing.length > 0) {
      // Already open — close it
      this.app.workspace.detachLeavesOfType(SIDEBAR_VIEW_TYPE);
    } else {
      // Open in the right sidebar.
      // getRightLeaf(false) reuses an existing right-panel leaf if available,
      // rather than always splitting a new one.
      const leaf = this.app.workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
        this.app.workspace.revealLeaf(leaf);
      }
    }
  }
}
