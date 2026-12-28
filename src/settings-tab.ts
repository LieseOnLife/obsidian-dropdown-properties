import { ButtonComponent, ConfirmationModal, PluginSettingTab, type App, type Setting, type SettingDefinitionItem } from "obsidian";
import type DropdownPropertiesPlugin from "./main";
import {
  DEFAULT_PRIORITY_OPTIONS,
  moveItem,
  newOption,
  optionProblem,
  validateOptions,
  type DropdownOption,
} from "./options";
import { DEFAULT_SETTINGS } from "./settings";
import { renderPill } from "./widget";

type RowAction = "up" | "down" | "delete";

interface OptionRow {
  labelEl: HTMLInputElement;
  buttons: Record<RowAction, HTMLButtonElement>;
  showProblem(): void;
}

const copyOptions = (options: readonly DropdownOption[]): DropdownOption[] => options.map((option) => ({ ...option }));

/**
 * Edits the options of the first configured property.
 *
 * Edits happen on `draft`; the plugin's settings change only when the whole draft is valid. So a
 * blank or duplicate label shows its error while pills, the dropdown and `data.json` keep the last
 * valid list. Leaving the tab drops a draft that is still invalid.
 */
export class DropdownPropertiesSettingTab extends PluginSettingTab {
  private draft: DropdownOption[];
  private rows: OptionRow[] = [];

  constructor(
    app: App,
    private readonly host: DropdownPropertiesPlugin,
  ) {
    super(app, host);
    this.draft = this.savedOptions();
  }

  private savedOptions(): DropdownOption[] {
    return copyOptions(this.host.settings.properties[0]?.options ?? []);
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    this.rows.length = this.draft.length;
    const property = this.host.settings.properties[0];
    if (!property) {
      return [
        {
          name: "No properties",
          desc: "No property shows as a pill. Reset brings back priority with its six pink options. Your notes don't change.",
          render: (setting) => {
            setting.addButton((button) => button.setButtonText("Reset").onClick(() => this.restoreDefaults()));
          },
        },
      ];
    }
    return [
      {
        name: `Options for ${property.name}`,
        desc:
          "The dropdown offers these options in this order. Renaming or deleting an option doesn't change your notes: " +
          "a note with the old label keeps it and shows it with a red outline until you pick an option.",
      },
      {
        type: "group",
        id: "options",
        items: this.draft.map((_option, index) => ({
          name: `Option ${index + 1}`,
          searchable: false,
          render: (setting: Setting) => this.renderRow(setting, index),
        })),
      },
      {
        name: "Add an option",
        render: (setting) => {
          setting.addButton((button) => button.setButtonText("Add option").onClick(() => this.addOption()));
        },
      },
      {
        name: "Reset to the default options",
        desc: "Brings back the six pink options and discards your changes.",
        render: (setting) => {
          setting.addButton((button) =>
            button
              .setButtonText("Reset options")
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
    this.draft = this.savedOptions();
    // Obsidian renders the next opening from definitions made now. It calls hide() while this tab
    // still counts as active, so wait until it doesn't, or update() would draw the closing tab again.
    queueMicrotask(() => this.update());
  }

  private renderRow(setting: Setting, index: number): void {
    const option = this.draft[index];
    const property = this.host.settings.properties[0];
    if (!option || !property) return;
    setting.setClass("dropdown-option-setting");
    const position = `option ${index + 1}`;
    setting.nameEl.empty();
    const pillEl = setting.nameEl.createSpan();
    const paint = (): void => {
      // A blank label would collapse the pill.
      const shown = option.label.trim() === "" ? { ...option, label: "\u00a0" } : option;
      renderPill(pillEl, { kind: "option", index, option: shown }, property.name, this.draft);
      pillEl.addClass("dropdown-pill-preview");
      pillEl.removeAttribute("title");
    };
    paint();

    let labelEl!: HTMLInputElement;
    setting.addText((text) => {
      labelEl = text.inputEl;
      labelEl.setAttribute("aria-label", `Label of ${position}`);
      text.setValue(option.label).onChange((label) => {
        option.label = label;
        paint();
        for (const row of this.rows) row.showProblem();
      });
      labelEl.addEventListener("change", () => this.commit());
    });
    // ColorComponent only reports the final pick; the preview should follow while the picker is open.
    const colorEl = setting.controlEl.createEl("input", { type: "color", attr: { "aria-label": `Color of ${position}` } });
    colorEl.value = option.color;
    colorEl.addEventListener("input", () => {
      option.color = colorEl.value;
      paint();
    });
    colorEl.addEventListener("change", () => this.commit());
    const last = this.draft.length - 1;
    const button = (icon: string, tooltip: string, disabled: boolean, onClick: () => void): HTMLButtonElement => {
      const { buttonEl } = new ButtonComponent(setting.controlEl)
        .setIcon(icon)
        .setTooltip(tooltip)
        .setDisabled(disabled)
        .onClick(onClick);
      // One step per press: at an end, focus moves to the opposite button, and a held Enter would undo the move.
      buttonEl.addEventListener("keydown", (event) => {
        if (event.repeat && event.key === "Enter") event.preventDefault();
      });
      return buttonEl;
    };
    this.rows[index] = {
      labelEl,
      buttons: {
        up: button("lucide-arrow-up", `Move ${position} up`, index === 0, () => this.move(index, -1)),
        down: button("lucide-arrow-down", `Move ${position} down`, index === last, () => this.move(index, 1)),
        delete: button("lucide-trash-2", `Delete ${position}`, last === 0, () => this.deleteOption(index)),
      },
      showProblem: () => {
        const problem = optionProblem(this.draft, index);
        setting.setErrorMessage(problem);
        labelEl.setAttribute("aria-invalid", String(problem !== null));
      },
    };
    this.rows[index].showProblem();
  }

  private addOption(): void {
    this.draft.push(newOption(this.draft));
    this.redraw();
    const { labelEl } = this.rows[this.draft.length - 1] ?? {};
    labelEl?.focus();
    labelEl?.select();
  }

  private deleteOption(index: number): void {
    if (this.draft.length <= 1) return;
    this.draft.splice(index, 1);
    this.redraw();
    this.rows[Math.min(index, this.draft.length - 1)]?.labelEl.focus();
  }

  private move(index: number, offset: -1 | 1): void {
    this.draft = moveItem(this.draft, index, index + offset);
    this.redraw();
    // Follow the option, so pressing again keeps moving it. At an end that button is disabled.
    const buttons = this.rows[index + offset]?.buttons;
    if (!buttons) return;
    const [same, other] = offset < 0 ? [buttons.up, buttons.down] : [buttons.down, buttons.up];
    (same.disabled ? other : same).focus();
  }

  private confirmReset(): void {
    const modal = new ConfirmationModal(this.app);
    modal.setTitle("Reset to the default options?");
    modal.setContent("Your labels, colors and order are replaced by the six pink options. Your notes don't change.");
    modal
      .addButton((button) =>
        button
          .setButtonText("Reset options")
          .setDestructive()
          .onClick(() => {
            this.draft = copyOptions(DEFAULT_PRIORITY_OPTIONS);
            this.redraw();
          }),
      )
      .addCancelButton()
      .open();
  }

  /** Saves the draft if it's valid, then redraws the rows from it. */
  private redraw(): void {
    this.commit();
    this.update();
  }

  private commit(): void {
    const [property, ...others] = this.host.settings.properties;
    if (!property || validateOptions(this.draft) !== null) return;
    if (JSON.stringify(this.draft) === JSON.stringify(property.options)) return;
    void this.host.applySettings({ properties: [{ name: property.name, options: this.draft }, ...others] });
  }

  private restoreDefaults(): void {
    void this.host.applySettings(DEFAULT_SETTINGS);
    this.draft = this.savedOptions();
    this.update();
  }
}
