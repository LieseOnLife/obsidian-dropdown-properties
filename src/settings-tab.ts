import {
  ButtonComponent,
  ConfirmationModal,
  PluginSettingTab,
  type App,
  type Setting,
  type SettingDefinitionItem,
  type SettingGroupItem,
} from "obsidian";
import type DropdownPropertiesPlugin from "./main";
import { labelsInNotes } from "./note-values";
import { moveItem, newOption, optionProblem, propertyNameProblem, validateProperties, type DropdownOption, type DropdownProperty } from "./options";
import { applySequence, matchingSequenceId, newProperty, PINK_SEQUENCES, starterOptions } from "./palettes";
import { DEFAULT_SETTINGS } from "./settings";
import { renderPill } from "./widget";

type RowAction = "up" | "down" | "delete";

interface OptionRow {
  labelEl: HTMLInputElement;
  buttons: Record<RowAction, HTMLButtonElement>;
  /** Shows the option's current label and color. */
  paint(): void;
  showProblem(): void;
}

/** The rendered controls of one property. */
interface PropertyRows {
  nameEl?: HTMLInputElement;
  showNameProblem?(): void;
  showSequence?(): void;
  options: OptionRow[];
}

const CUSTOM = "custom";

const labelsOf = ({ options }: DropdownProperty): string => JSON.stringify(options.map(({ label }) => label));

/** One step per press: a click can move focus to another button, which a held Enter would press too. */
function ignoreHeldEnter(buttonEl: HTMLButtonElement): void {
  buttonEl.addEventListener("keydown", (event) => {
    if (event.repeat && event.key === "Enter") event.preventDefault();
  });
}

/**
 * Edits the configured properties and their options.
 *
 * Edits happen on `draft`; the plugin's settings change only when the whole draft is valid. So a
 * blank or duplicate name or label shows its error while pills, the dropdown and `data.json` keep
 * the last valid settings. Leaving the tab drops a draft that is still invalid.
 */
export class DropdownPropertiesSettingTab extends PluginSettingTab {
  private draft: DropdownProperty[] = [];
  /** The settings `draft` started from or was last saved as, as JSON. While `draft` equals it, there's nothing to save. */
  private synced = "";
  private rows: PropertyRows[] = [];
  /** Whether a rename or mode switch replaced options whose old rows are still on screen. */
  private stale = false;
  /** Whether the field in use holds an edit that no `change` event has reported yet, or may have its list or picker open. */
  private typing = false;
  /** Whether a button is held down. Replacing it before it's released would lose its click. */
  private pressing = false;
  /** The rows on screen when the pointer last went down, until its click. */
  private pressedRows: PropertyRows[] | null = null;
  private addPropertyEl: HTMLButtonElement | null = null;
  /** The name, mode and labels that properties added to this draft were last filled with. */
  private readonly filled = new WeakMap<DropdownProperty, { name: string; multi: boolean; labels: string }>();
  /** The properties the last reset replaced, for "Undo reset". Kept only in memory. */
  private beforeReset: DropdownProperty[] | null = null;

  constructor(
    app: App,
    private readonly host: DropdownPropertiesPlugin,
  ) {
    super(app, host);
    this.loadDraft();
    this.containerEl.addEventListener("input", () => (this.typing = true));
    this.containerEl.addEventListener(
      "pointerdown",
      ({ target, button, isPrimary }) => {
        // Only the main button and the first finger click.
        if (button !== 0 || !isPrimary) return;
        this.pressedRows = this.rows;
        if ((target as Element).closest("button, .checkbox-container")) this.holdRedraw();
      },
      { capture: true },
    );
    // A tap's click comes a moment after the finger lifts. If the rows were redrawn in between, it
    // lands on whatever is there now, such as the Delete of another option.
    this.containerEl.addEventListener(
      "click",
      (event) => {
        // The click of a key press has no detail.
        if (event.detail === 0) return;
        const { pressedRows } = this;
        this.pressedRows = null;
        if (!pressedRows || pressedRows === this.rows) return;
        event.preventDefault();
        event.stopPropagation();
      },
      { capture: true },
    );
    // Undoing an unsaved edit by hand can leave the rows outdated without anything being saved.
    this.containerEl.addEventListener("focusout", () => {
      this.typing = false;
      this.settingsChanged();
      this.showRefilled();
    });
  }

  private loadDraft(): void {
    this.draft = structuredClone(this.host.settings.properties);
    this.synced = JSON.stringify(this.draft);
  }

  /** Whether something else changed the settings and no unsaved edit here outranks that. */
  private get outdated(): boolean {
    return JSON.stringify(this.draft) === this.synced && JSON.stringify(this.host.settings.properties) !== this.synced;
  }

  /** Redraws outdated rows at once, so the next click here can't save old settings over newer ones. */
  settingsChanged(): void {
    if (this.outdated) this.update();
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    if (this.outdated) this.loadDraft();
    this.stale = false;
    this.typing = false;
    this.pressing = false;
    this.rows = this.draft.map((property, p) => {
      const rows = this.rows[p] ?? { options: [] };
      rows.options.length = property.options.length;
      return rows;
    });
    return [
      this.draft.length === 0
        ? {
            name: "No properties",
            desc: "No property shows as a pill. Add one, or reset to bring back priority. Your notes don't change.",
          }
        : {
            name: "Properties shown as pills",
            desc:
              "A property's dropdown offers its options in this order. Changes here never edit your notes: " +
              "after you rename or delete an option, a note with the old label keeps it, with a red outline, until you pick another.",
          },
      ...this.draft.map((_property, p) => this.propertyGroup(p)),
      {
        name: "Add a property",
        desc:
          "Its options start as the text, whole numbers, true/false values and lists your notes already have, topped up to at least three. " +
          "Until you edit an option or close Settings, renaming the property or switching Allow multiple values fills them again.",
        render: (setting) => {
          setting.addButton((button) => {
            button.setButtonText("Add property").onClick(() => this.addProperty());
            this.addPropertyEl = button.buttonEl;
            ignoreHeldEnter(button.buttonEl);
          });
        },
      },
      {
        name: "Reset to defaults",
        desc:
          "Brings back priority with its six pink options and discards every other property." +
          (this.beforeReset ? " Undo reset replaces what's here now with what you had before. It's available until Obsidian or this plugin restarts." : ""),
        render: (setting) => {
          if (this.beforeReset) setting.addButton((button) => button.setButtonText("Undo reset").onClick(() => this.undoReset()));
          setting.addButton((button) =>
            button
              .setButtonText("Reset to defaults")
              .setDestructive()
              .onClick(() => this.confirmReset()),
          );
        },
      },
    ];
  }

  /** Saves an edit that never got a change event, or drops an invalid draft. */
  override hide(): void {
    this.commit();
    this.loadDraft();
    // Obsidian renders the next opening from definitions made now. It calls hide() while this tab
    // still counts as active, so wait until it doesn't, or update() would draw the closing tab again.
    queueMicrotask(() => this.update());
  }

  private propertyGroup(p: number): SettingDefinitionItem {
    const options = this.draft[p]?.options ?? [];
    return {
      type: "group",
      id: `property-${p}`,
      heading: `Property ${p + 1}`,
      items: [
        {
          name: "Property name",
          desc: "Upper and lower case count as the same.",
          render: (setting) => this.renderName(setting, p),
        },
        {
          name: "Allow multiple values",
          desc:
            "Off: a note has one option. An option like [a, b] saves that whole list. " +
            "On: a note has any combination of options, each shown as its own pill.",
          render: (setting) => this.renderMulti(setting, p),
        },
        {
          name: "Color sequence",
          desc: "Recolors every option of this property.",
          render: (setting) => this.renderSequence(setting, p),
        },
        ...options.map(
          (_option, i): SettingGroupItem => ({
            name: `Option ${i + 1}`,
            searchable: false,
            render: (setting) => this.renderOption(setting, p, i),
          }),
        ),
        {
          name: "Add an option",
          render: (setting) => {
            setting.addButton((button) => {
              button.setButtonText("Add option").onClick(() => this.addOption(p));
              button.buttonEl.setAttribute("aria-label", `Add option to property ${p + 1}`);
            });
          },
        },
      ],
    };
  }

  private renderName(setting: Setting, p: number): void {
    const property = this.draft[p];
    const rows = this.rows[p];
    if (!property || !rows) return;
    setting.setClass("dropdown-name-setting");
    setting.addText((text) => {
      const nameEl = text.inputEl;
      nameEl.setAttribute("aria-label", `Name of property ${p + 1}`);
      text.setValue(property.name).onChange((name) => {
        property.name = name;
        for (const other of this.rows) other.showNameProblem?.();
      });
      nameEl.addEventListener("change", () => this.commitField());
      rows.nameEl = nameEl;
      rows.showNameProblem = () => {
        const problem = propertyNameProblem(this.draft, p);
        setting.setErrorMessage(problem);
        nameEl.setAttribute("aria-invalid", String(problem !== null));
      };
    });
    this.addIconButton(setting, "lucide-trash-2", `Delete property ${p + 1}`, false, () => this.deleteProperty(p));
    rows.showNameProblem?.();
  }

  private renderMulti(setting: Setting, p: number): void {
    const property = this.draft[p];
    const rows = this.rows[p];
    if (!property || !rows) return;
    setting.addToggle((toggle) => {
      toggle.toggleEl.setAttribute("aria-label", `Allow multiple values for property ${p + 1}`);
      toggle.setValue(property.multi === true).onChange((multi) => {
        if (multi) property.multi = true;
        else delete property.multi;
        // Before saving, because a list option such as [a, b] isn't valid with multiple values.
        this.refill(property);
        // Rows of replaced options are redrawn instead.
        if (!this.stale) for (const row of rows.options) row.showProblem();
        this.commitField();
        // Switching back can undo the only unsaved edit, and the switch keeps focus.
        if (this.outdated) this.updateInPlace();
      });
    });
  }

  private renderSequence(setting: Setting, p: number): void {
    const property = this.draft[p];
    const rows = this.rows[p];
    if (!property || !rows) return;
    setting.addDropdown((dropdown) => {
      const { selectEl } = dropdown;
      selectEl.setAttribute("aria-label", `Color sequence of property ${p + 1}`);
      selectEl.addEventListener("focus", () => (this.typing = true));
      for (const { id, name } of PINK_SEQUENCES) dropdown.addOption(id, name);
      // Only reports colors picked one by one, so it can't be chosen.
      const customEl = selectEl.createEl("option", { value: CUSTOM, text: "Custom" });
      customEl.disabled = true;
      rows.showSequence = () => {
        const id = matchingSequenceId(property.options);
        customEl.hidden = id !== null;
        dropdown.setValue(id ?? CUSTOM);
      };
      rows.showSequence();
      dropdown.onChange((id) => {
        // The option rows hold on to these objects, so recolor them in place.
        applySequence(property.options, id).forEach((option, i) => Object.assign(property.options[i] ?? {}, option));
        for (const row of rows.options) row.paint();
        rows.showSequence?.();
        this.commitField();
      });
    });
  }

  private renderOption(setting: Setting, p: number, i: number): void {
    const property = this.draft[p];
    const option = property?.options[i];
    const rows = this.rows[p];
    if (!property || !option || !rows) return;
    setting.setClass("dropdown-option-setting");
    const position = `option ${i + 1} of property ${p + 1}`;
    setting.nameEl.empty();
    const pillEl = setting.nameEl.createSpan();
    const paintPill = (): void => {
      // A blank label would collapse the pill.
      const shown = option.label.trim() === "" ? { ...option, label: "\u00a0" } : option;
      renderPill(pillEl, { kind: "option", index: i, option: shown }, property.name, property.options);
      pillEl.addClass("dropdown-pill-preview");
      pillEl.removeAttribute("title");
    };

    let labelEl!: HTMLInputElement;
    setting.addText((text) => {
      labelEl = text.inputEl;
      labelEl.setAttribute("aria-label", `Label of ${position}`);
      text.setValue(option.label).onChange((label) => {
        if (property.options[i] !== option) return this.updateInPlace();
        option.label = label;
        paintPill();
        for (const row of rows.options) row.showProblem();
      });
      labelEl.addEventListener("change", () => this.commitField());
    });
    // ColorComponent only reports the final pick; the preview should follow while the picker is open.
    const colorEl = setting.controlEl.createEl("input", { type: "color", attr: { "aria-label": `Color of ${position}` } });
    colorEl.addEventListener("focus", () => {
      // A replaced option can't take a color, so its swatch doesn't hold up the redraw.
      if (property.options[i] === option) this.typing = true;
    });
    colorEl.addEventListener("input", () => {
      if (property.options[i] !== option) return this.updateInPlace();
      option.color = colorEl.value;
      // Colors picked by hand can match another sequence, so they don't show that this was edited.
      this.filled.delete(property);
      paintPill();
      rows.showSequence?.();
    });
    colorEl.addEventListener("change", () => this.commitField());
    const last = property.options.length - 1;
    const row: OptionRow = {
      labelEl,
      buttons: {
        up: this.addIconButton(setting, "lucide-arrow-up", `Move ${position} up`, i === 0, () => this.moveOption(p, option, -1)),
        down: this.addIconButton(setting, "lucide-arrow-down", `Move ${position} down`, i === last, () => this.moveOption(p, option, 1)),
        delete: this.addIconButton(setting, "lucide-trash-2", `Delete ${position}`, last === 0, () => this.deleteOption(p, option)),
      },
      paint: () => {
        colorEl.value = option.color;
        paintPill();
      },
      showProblem: () => {
        const problem = optionProblem(property.options, i, property.multi);
        setting.setErrorMessage(problem);
        labelEl.setAttribute("aria-invalid", String(problem !== null));
      },
    };
    rows.options[i] = row;
    row.paint();
    row.showProblem();
  }

  private addIconButton(setting: Setting, icon: string, tooltip: string, disabled: boolean, onClick: () => void): HTMLButtonElement {
    const { buttonEl } = new ButtonComponent(setting.controlEl)
      .setIcon(icon)
      .setTooltip(tooltip)
      .setDisabled(disabled)
      .onClick(onClick);
    ignoreHeldEnter(buttonEl);
    return buttonEl;
  }

  private addProperty(): void {
    const property = newProperty(this.draft, (name) => labelsInNotes(this.app, name));
    this.filled.set(property, { name: property.name, multi: false, labels: labelsOf(property) });
    this.draft.push(property);
    this.redraw();
    const nameEl = this.rows.at(-1)?.nameEl;
    nameEl?.focus();
    nameEl?.select();
  }

  private deleteProperty(p: number): void {
    this.draft.splice(p, 1);
    this.redraw();
    (this.rows[Math.min(p, this.draft.length - 1)]?.nameEl ?? this.addPropertyEl)?.focus();
  }

  private addOption(p: number): void {
    this.commit();
    const options = this.draft[p]?.options;
    if (!options) return;
    options.push(newOption(options));
    this.redraw();
    const labelEl = this.rows[p]?.options.at(-1)?.labelEl;
    labelEl?.focus();
    labelEl?.select();
  }

  private deleteOption(p: number, option: DropdownOption): void {
    this.commit();
    const options = this.draft[p]?.options;
    if (!options || options.length <= 1) return;
    const i = options.indexOf(option);
    if (i < 0) return this.updateInPlace();
    options.splice(i, 1);
    this.redraw();
    this.rows[p]?.options[Math.min(i, options.length - 1)]?.labelEl.focus();
  }

  private moveOption(p: number, option: DropdownOption, offset: -1 | 1): void {
    this.commit();
    const property = this.draft[p];
    if (!property) return;
    const i = property.options.indexOf(option);
    if (i < 0) return this.updateInPlace();
    property.options = moveItem(property.options, i, i + offset);
    this.redraw();
    // Follow the option, so pressing again keeps moving it. At an end that button is disabled.
    const buttons = this.rows[p]?.options[i + offset]?.buttons;
    if (!buttons) return;
    const [same, other] = offset < 0 ? [buttons.up, buttons.down] : [buttons.down, buttons.up];
    (same.disabled ? other : same).focus();
  }

  private confirmReset(): void {
    const modal = new ConfirmationModal(this.app);
    modal.setTitle("Reset to defaults?");
    modal.setContent(
      "Your properties, with their labels, colors and order, are replaced by priority and its six pink options. " +
        "Your notes don't change. You can undo this until Obsidian or this plugin restarts.",
    );
    modal
      .addButton((button) =>
        button
          .setButtonText("Reset to defaults")
          .setDestructive()
          .onClick(() => {
            const { properties } = this.host.settings;
            // Resetting the defaults again discards nothing, so the earlier reset can still be undone.
            if (JSON.stringify(properties) !== JSON.stringify(DEFAULT_SETTINGS.properties)) this.beforeReset = structuredClone(properties);
            this.replaceAll(structuredClone(DEFAULT_SETTINGS.properties));
          }),
      )
      .addCancelButton()
      .open();
  }

  private undoReset(): void {
    const properties = this.beforeReset;
    if (!properties) return;
    this.beforeReset = null;
    this.replaceAll(properties);
    // The pressed button is gone, so show what came back.
    (this.rows[0]?.nameEl ?? this.addPropertyEl)?.focus();
  }

  /** Replaces every property, including any that something else changed since the draft was loaded. */
  private replaceAll(properties: DropdownProperty[]): void {
    this.synced = JSON.stringify(this.host.settings.properties);
    this.draft = properties;
    // The defaults and the settings from before a reset were both in use, even with labels that can't be saved now.
    this.commit(true);
    this.update();
  }

  /** Saves the draft if it's valid, then redraws the rows from it. */
  private redraw(): void {
    this.commit();
    this.update();
  }

  /** Redraws the rows with focus on the same control. */
  private updateInPlace(): void {
    const { activeElement } = this.containerEl.ownerDocument;
    const label = this.containerEl.contains(activeElement) ? activeElement?.getAttribute("aria-label") : null;
    this.update();
    if (label) this.containerEl.querySelector<HTMLElement>(`[aria-label="${label}"]`)?.focus();
  }

  /**
   * Saves the draft if it's valid or was in use before, with the values of each new name. The option buttons call it first,
   * because on a phone or tablet a tap can come before the field in use reports its change.
   */
  private commit(wasInUse = false): void {
    if (JSON.stringify(this.draft) === this.synced || validateProperties(this.draft, wasInUse) !== null) return;
    for (const property of this.draft) this.refill(property);
    this.synced = JSON.stringify(this.draft);
    void this.host.applySettings({ properties: this.draft });
  }

  /** Gives a new property the values of its new name or mode, unless its options were edited since it was filled. */
  private refill(property: DropdownProperty): void {
    const { name, multi = false } = property;
    const filled = this.filled.get(property);
    if (!filled || (filled.name === name && filled.multi === multi)) return;
    const sequenceId = matchingSequenceId(property.options);
    if (sequenceId === null || labelsOf(property) !== filled.labels) {
      this.filled.delete(property);
      return;
    }
    property.options = starterOptions(labelsInNotes(this.app, name, multi), sequenceId);
    this.filled.set(property, { name, multi, labels: labelsOf(property) });
    this.stale = true;
  }

  /** Saves when a field is left. */
  private commitField(): void {
    this.typing = false;
    this.commit();
    this.showRefilled();
  }

  /** Keeps a pressed button on screen until it's released, or until its window can't tell anymore. */
  private holdRedraw(): void {
    const { win } = this.containerEl;
    const events = ["pointerup", "pointercancel", "blur"];
    this.pressing = true;
    const release = (): void => {
      for (const event of events) win.removeEventListener(event, release);
      this.pressing = false;
      // Waits for a timer, so the click comes first.
      this.showRefilled();
    };
    for (const event of events) win.addEventListener(event, release);
  }

  /**
   * Shows the options that a rename or mode switch brought, once focus has reached the next control and can be kept there.
   * While something is being typed, that waits until its field is left: a redrawn field wouldn't report the edit.
   */
  private showRefilled(): void {
    if (!this.stale) return;
    setTimeout(() => {
      if (this.stale && !this.typing && !this.pressing) this.updateInPlace();
    });
  }
}
