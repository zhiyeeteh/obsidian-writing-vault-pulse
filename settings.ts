import { App, PluginSettingTab, Setting } from "obsidian";
// `import type` avoids a circular dependency: main imports settings,
// settings imports main's type — `type` makes it compile-time only.
import type VaultPulsePlugin from "./main";

// ---------------------------------------------------------------------------
// Settings shape
// ---------------------------------------------------------------------------

export interface VaultPulseSettings {
  /** Master switch — pause all tracking when false. */
  trackingEnabled: boolean;
}

export const DEFAULT_SETTINGS: VaultPulseSettings = {
  trackingEnabled: true,
};

// ---------------------------------------------------------------------------
// Settings tab (shown in Obsidian → Settings → Community plugins → Vault Pulse)
// ---------------------------------------------------------------------------

export class VaultPulseSettingTab extends PluginSettingTab {
  plugin: VaultPulsePlugin;

  constructor(app: App, plugin: VaultPulsePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Vault Pulse" });

    new Setting(containerEl)
      .setName("Enable tracking")
      .setDesc(
        "Track writing activity in this vault. Disable to pause all tracking without uninstalling the plugin."
      )
      .addToggle((toggle) =>
        toggle
          .setValue(DEFAULT_SETTINGS.trackingEnabled)
          .onChange((value) => {
            // Full settings persistence (loadData / saveData) will be
            // wired up in session 2 alongside the sidebar.
            console.log("[VaultPulse] Tracking enabled:", value);
          })
      );
  }
}
