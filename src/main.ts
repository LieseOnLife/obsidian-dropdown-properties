import { Notice, Plugin } from "obsidian";
import { DEFAULT_SETTINGS, settingsFromData, type DropdownPropertiesSettings } from "./settings";
import { DropdownPropertiesSettingTab } from "./settings-tab";
import { installDropdownWidget, notifyPropertyKeysChanged, refreshWidgets } from "./widget";

const keysOf = ({ properties }: DropdownPropertiesSettings): Set<string> =>
  new Set(properties.map(({ name }) => name.toLowerCase()));

export default class DropdownPropertiesPlugin extends Plugin {
  override settings: DropdownPropertiesSettings = structuredClone(DEFAULT_SETTINGS);
  private settingTab: DropdownPropertiesSettingTab | null = null;
  private saveWarning: Notice | null = null;
  /** Counts saves, so only the latest one reports whether it worked. */
  private saveSequence = 0;
  private turnedOff = false;

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.register(installDropdownWidget(this));
    this.register(() => {
      this.turnedOff = true;
      this.saveWarning?.hide();
      this.saveWarning = null;
    });
    this.settingTab = new DropdownPropertiesSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
  }

  async loadSettings(): Promise<void> {
    this.settings = settingsFromData(await this.loadData());
  }

  /**
   * Switches to `next`, then saves it. Everything before the first `await` runs at once: open menus
   * close and every row gets the right editor before the save, so no pick for an option or property
   * that's gone can reach a note, however slow the disk is.
   * Obsidian swallows write errors, so only reading the file back shows whether the save worked.
   */
  async applySettings(next: DropdownPropertiesSettings): Promise<void> {
    const before = keysOf(this.settings);
    const after = keysOf(next);
    this.settings = structuredClone(next);
    const save = ++this.saveSequence;
    refreshWidgets();
    notifyPropertyKeysChanged(this.app, [...before, ...after].filter((key) => before.has(key) !== after.has(key)));
    this.settingTab?.settingsChanged();

    await this.saveData(this.settings);
    const saved: unknown = await this.loadData();
    // A later save does its own check. Once the plugin is off, nothing would ever clear the message.
    if (this.turnedOff || save !== this.saveSequence) return;
    this.saveWarning?.hide();
    this.saveWarning = null;
    if (JSON.stringify(saved) === JSON.stringify(this.settings)) return;
    this.showSaveWarning();
  }

  private showSaveWarning(): void {
    // Obsidian shows a Notice in the active window, usually Settings, and it goes when that window closes.
    const shownIn = activeWindow;
    const warning = new Notice(
      "Dropdown Properties couldn't save your settings. They work until Obsidian restarts, then they're lost. " +
        `Check that ${this.manifest.dir}/data.json can be read and written and the disk isn't full, then change a setting to save again.`,
      0,
    );
    this.saveWarning = warning;
    if (shownIn === window) return;
    // By then Obsidian has made the main window active again, so the next Notice shows there.
    shownIn.addEventListener("pagehide", () => {
      if (this.saveWarning === warning) this.showSaveWarning();
    });
  }
}
