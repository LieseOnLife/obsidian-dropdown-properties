import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type DropdownPropertiesPlugin from "../src/main";
import { DEFAULT_SETTINGS, type DropdownPropertiesSettings } from "../src/settings";
import { DropdownPropertiesSettingTab } from "../src/settings-tab";

/** Stand-ins for the parts of Obsidian's settings that the tab uses. `screen` holds what the last `update()` rendered. */
const { screen, FakeTab, FakeModal, FakeButton } = vi.hoisted(() => {
  class FakeElement extends EventTarget {
    readonly attributes: Record<string, string> = {};
    readonly dataset: Record<string, string> = {};
    readonly styles: Record<string, string> = {};
    readonly style = {
      setProperty: (name: string, value: string) => void (this.styles[name] = value),
      removeProperty: (name: string) => void delete this.styles[name],
    };
    text = "";
    title = "";
    value = "";
    disabled = false;
    hidden = false;
    /** The values a dropdown offers. */
    readonly choices: string[] = [];
    empty(): void {
      this.text = "";
    }
    setText(text: string): void {
      this.text = text;
    }
    addClass(): void {}
    removeClass(): void {}
    getAttribute(name: string): string | null {
      return this.attributes[name] ?? null;
    }
    setAttribute(name: string, value: string): void {
      this.attributes[name] = value;
    }
    removeAttribute(name: string): void {
      delete this.attributes[name];
    }
    createSpan(): FakeElement {
      return (screen.pills[screen.pills.length] = new FakeElement());
    }
    createEl(tag: string, { attr = {}, text = "", value = "" }: { attr?: Record<string, string>; text?: string; value?: string }): FakeElement {
      const el = new FakeElement();
      Object.assign(el.attributes, attr);
      el.text = text;
      el.value = value;
      if (tag === "option") this.choices.push(value);
      screen.elements.push(el);
      return el;
    }
    focus(): void {
      screen.focused = this;
    }
    select(): void {
      screen.selected = this;
    }
  }
  const screen = {
    elements: [] as FakeElement[],
    pills: [] as FakeElement[],
    names: [] as string[],
    errors: new Map<object, string>(),
    toggles: new Set<object>(),
    focused: null as FakeElement | null,
    selected: null as FakeElement | null,
    modal: null as FakeModal | null,
  };
  class FakeButton {
    readonly buttonEl = new FakeElement().createEl("button", {});
    setButtonText(text: string): this {
      this.buttonEl.text = text;
      return this;
    }
    setIcon(): this {
      return this;
    }
    setDestructive(): this {
      return this;
    }
    setTooltip(tooltip: string): this {
      this.buttonEl.attributes["aria-label"] = tooltip;
      return this;
    }
    setDisabled(disabled: boolean): this {
      this.buttonEl.disabled = disabled;
      return this;
    }
    onClick(click: () => void): this {
      this.buttonEl.addEventListener("click", click);
      return this;
    }
  }
  class FakeText {
    readonly inputEl = new FakeElement().createEl("input", {});
    setValue(value: string): this {
      this.inputEl.value = value;
      return this;
    }
    onChange(callback: (value: string) => void): this {
      this.inputEl.addEventListener("input", () => callback(this.inputEl.value));
      return this;
    }
  }
  class FakeDropdown {
    readonly selectEl = new FakeElement().createEl("select", {});
    addOption(value: string): this {
      this.selectEl.choices.push(value);
      return this;
    }
    /** Like a real `<select>`, shows nothing for a value it doesn't offer. */
    setValue(value: string): this {
      this.selectEl.value = this.selectEl.choices.includes(value) ? value : "";
      return this;
    }
    onChange(callback: (value: string) => void): this {
      this.selectEl.addEventListener("change", () => callback(this.selectEl.value));
      return this;
    }
  }
  class FakeToggle {
    /** Takes focus and clicks. Its checkbox can't be focused in Obsidian. */
    readonly toggleEl = new FakeElement().createEl("label", {});
    constructor() {
      screen.toggles.add(this.toggleEl);
    }
    setValue(value: boolean): this {
      this.toggleEl.value = String(value);
      return this;
    }
    onChange(callback: (value: boolean) => void): this {
      this.toggleEl.addEventListener("click", () => {
        this.setValue(this.toggleEl.value !== "true");
        callback(this.toggleEl.value === "true");
      });
      return this;
    }
  }
  class FakeSetting {
    readonly nameEl = new FakeElement();
    readonly controlEl = new FakeElement();
    setClass(): this {
      return this;
    }
    addText(build: (text: FakeText) => void): this {
      build(new FakeText());
      return this;
    }
    addDropdown(build: (dropdown: FakeDropdown) => void): this {
      build(new FakeDropdown());
      return this;
    }
    addButton(build: (button: FakeButton) => void): this {
      build(new FakeButton());
      return this;
    }
    addToggle(build: (toggle: FakeToggle) => void): this {
      build(new FakeToggle());
      return this;
    }
    setErrorMessage(message: string | null): this {
      if (message === null) screen.errors.delete(this);
      else screen.errors.set(this, message);
      return this;
    }
  }
  interface Definition {
    name?: string;
    items?: Definition[];
    render?: (setting: FakeSetting) => void;
  }
  class FakeTab {
    readonly containerEl = Object.assign(new FakeElement(), {
      win: new EventTarget(),
      ownerDocument: {
        get activeElement() {
          return screen.focused;
        },
      },
      /** Keeps capture listeners apart, so `clickThrough` can run them before the control's own. */
      addEventListener(type: string, listener: EventListener, options?: AddEventListenerOptions): void {
        EventTarget.prototype.addEventListener.call(this, options?.capture ? `capture ${type}` : type, listener);
      },
      contains: (el: FakeElement | null) => el !== null && screen.elements.includes(el),
      querySelector: (selector: string) => screen.elements.find((el) => selector === `[aria-label="${el.attributes["aria-label"]}"]`) ?? null,
    });
    constructor(readonly app: unknown) {}
    update(): void {
      const definitions = (this as unknown as { getSettingDefinitions(): Definition[] }).getSettingDefinitions();
      Object.assign(screen, { elements: [], pills: [], names: [], errors: new Map(), focused: null, selected: null });
      for (const { name, render } of definitions.flatMap((definition) => definition.items ?? [definition])) {
        screen.names.push(name ?? "");
        render?.(new FakeSetting());
      }
    }
  }
  class FakeModal {
    confirm!: FakeButton;
    setTitle(): void {}
    setContent(): void {}
    addButton(build: (button: FakeButton) => void): this {
      this.confirm = new FakeButton();
      build(this.confirm);
      return this;
    }
    addCancelButton(): this {
      return this;
    }
    open(): void {
      screen.modal = this;
    }
  }
  return { screen, FakeTab, FakeModal, FakeButton };
});
vi.mock("obsidian", () => ({ PluginSettingTab: FakeTab, ConfirmationModal: FakeModal, ButtonComponent: FakeButton }));

/** The control with this aria-label or, for a plain button, this text. */
function control(label: string): (typeof screen.elements)[number] {
  const found = screen.elements.find((el) => (el.attributes["aria-label"] ?? el.text) === label);
  if (!found) throw new Error(`no control ${label}`);
  return found;
}
function click(label: string): void {
  expect(control(label).disabled).toBe(false);
  control(label).dispatchEvent(new Event("click"));
}
/** Holds a button down, and returns what releasing it does: a button that was replaced meanwhile gets no click. */
function hold(label: string, pointer = {}): () => void {
  const held = control(label);
  press(held, pointer);
  return () => {
    tab.containerEl.win.dispatchEvent(new Event("pointerup"));
    if (screen.elements.includes(held)) clickThrough(label);
  };
}
/** The pointer goes down on a button, or on empty space. */
function press(buttonEl: object | null, pointer = {}): void {
  const down = Object.assign(new Event("capture pointerdown"), { button: 0, isPrimary: true }, pointer);
  const own = buttonEl && screen.toggles.has(buttonEl) ? ".checkbox-container" : "button";
  Object.defineProperty(down, "target", { value: { closest: (selector: string) => (selector.split(", ").includes(own) ? buttonEl : null) } });
  tab.containerEl.dispatchEvent(down);
}
/** The click that ends a tap: it passes through the tab to the control. A key press clicks with a detail of 0. */
function clickThrough(label: string, detail = 1): void {
  const passing = Object.assign(new Event("capture click", { cancelable: true }), { detail });
  const stop = vi.spyOn(passing, "stopPropagation");
  tab.containerEl.dispatchEvent(passing);
  expect(passing.defaultPrevented).toBe(stop.mock.calls.length > 0);
  if (!passing.defaultPrevented) click(label);
}
/** Types without leaving the field: only `input` fires. */
function type(label: string, value: string): void {
  control(label).value = value;
  control(label).dispatchEvent(new Event("input"));
  // The stand-ins don't bubble events.
  tab.containerEl.dispatchEvent(new Event("input"));
}
/** Types or picks a value and leaves the control. */
function enter(label: string, value: string): void {
  type(label, value);
  control(label).dispatchEvent(new Event("change"));
}
function reset(): void {
  click("Reset to defaults");
  screen.modal?.confirm.buttonEl.dispatchEvent(new Event("click"));
}
const canUndoReset = () => screen.elements.some(({ text }) => text === "Undo reset");
const pillColors = () => screen.pills.map((pill) => pill.styles["--dropdown-bg"]);
const errors = () => [...screen.errors.values()];
const option = (label: string, color: string) => ({ label, color });

let host: { settings: DropdownPropertiesSettings; applySettings(next: DropdownPropertiesSettings): Promise<void> };
let saves: number;
/** The frontmatter of the vault's notes. */
let notes: Record<string, unknown>[];
const app = {
  vault: { getMarkdownFiles: () => notes },
  metadataCache: { getFileCache: (note: object) => ({ frontmatter: note }) },
} as unknown as App;
let tab: DropdownPropertiesSettingTab;
const names = () => host.settings.properties.map(({ name }) => name);
const labels = (p: number) => host.settings.properties[p]?.options.map(({ label }) => label);

function open(settings: DropdownPropertiesSettings = DEFAULT_SETTINGS): void {
  host = {
    settings: structuredClone(settings),
    applySettings: (next) => {
      saves++;
      host.settings = structuredClone(next);
      tab.settingsChanged();
      return Promise.resolve();
    },
  };
  tab = new DropdownPropertiesSettingTab(app, host as unknown as DropdownPropertiesPlugin);
  tab.update();
}
beforeEach(() => {
  saves = 0;
  notes = [];
  open();
});

describe("properties", () => {
  it("adds one in the next sequence and selects its name", () => {
    click("Add property");
    expect(names()).toEqual(["priority", "status"]);
    expect(control("Color sequence of property 1").value).toBe("classic-pink");
    expect(control("Color sequence of property 2").value).toBe("hot-magenta");
    expect(screen.focused).toBe(control("Name of property 2"));
    expect(screen.selected).toBe(control("Name of property 2"));
  });

  it("renames one once the field is left, and back", () => {
    type("Name of property 1", "stage");
    expect(saves).toBe(0);
    enter("Name of property 1", "stage");
    expect(names()).toEqual(["stage"]);
    enter("Name of property 1", "priority");
    expect(names()).toEqual(["priority"]);
  });

  it("reset replaces settings that something else changed while the tab showed the defaults", () => {
    click("Reset to defaults");
    host.settings = { properties: [{ name: "area", options: [option("A", "#111111")] }] };
    screen.modal?.confirm.buttonEl.dispatchEvent(new Event("click"));
    expect(host.settings).toEqual(DEFAULT_SETTINGS);
    expect(control("Name of property 1").value).toBe("priority");
  });

  it("deletes the last one, and reset brings back the default after a confirmation", () => {
    click("Delete property 1");
    expect(host.settings).toEqual({ properties: [] });
    expect(screen.names[0]).toBe("No properties");
    expect(screen.focused).toBe(control("Add property"));

    click("Reset to defaults");
    expect(names()).toEqual([]);
    screen.modal?.confirm.buttonEl.dispatchEvent(new Event("click"));
    expect(host.settings).toEqual(DEFAULT_SETTINGS);
    expect(screen.pills).toHaveLength(6);
  });

  it("marks both of two equal names, and clears both when one changes", () => {
    vi.useFakeTimers();
    click("Add property");
    enter("Name of property 2", "PRIORITY");
    expect(errors()).toEqual(Array(2).fill("Another property already has this name."));
    expect(control("Name of property 1").attributes["aria-invalid"]).toBe("true");
    expect(names()).toEqual(["priority", "status"]);

    enter("Name of property 1", "area");
    expect(errors()).toEqual([]);
    expect(names()).toEqual(["area", "PRIORITY"]);
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it.each(["", "  ", " stage"])("doesn't save the name %j", (name) => {
    enter("Name of property 1", name);
    expect(errors()).toHaveLength(1);
    expect(saves).toBe(0);
  });
});

describe("a new property", () => {
  const colors = (p: number) => host.settings.properties[p]?.options.map(({ color }) => color);
  const rename = (name: string) => {
    enter("Name of property 2", name);
    vi.runAllTimers();
  };
  beforeEach(() => {
    vi.useFakeTimers();
    notes = [{ status: "open", stage: "beta" }, { status: "done", stage: "alpha" }, { status: "open", stage: [["nested"]] }];
    click("Add property");
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts with the values in the notes, in pink shades", () => {
    expect(labels(1)).toEqual(["done", "open", "Option 3"]);
    expect(colors(1)).toEqual(["#880e4f", "#fa206c", "#ffbad2"]);
    expect(pillColors().slice(6)).toEqual(["#880e4f", "#fa206c", "#ffbad2"]);
  });

  it("takes the values of each new name, in the sequence picked for it", () => {
    enter("Color sequence of property 2", "dusty-rose");
    rename("stage");
    expect(labels(1)).toEqual(["alpha", "beta", "Option 3"]);
    expect(colors(1)).toEqual(["#6e2c46", "#c67389", "#f5ccd8"]);

    rename("elsewhere");
    expect(labels(1)).toEqual(["Option 1", "Option 2", "Option 3"]);
    rename("status");
    expect(labels(1)).toEqual(["done", "open", "Option 3"]);
  });

  it("shows those values once the name is left, with focus where it went", () => {
    enter("Name of property 2", "stage");
    control("Delete property 2").focus();
    vi.runAllTimers();
    expect(control("Label of option 1 of property 2").value).toBe("alpha");
    expect(screen.focused).toBe(control("Delete property 2"));
  });

  it.each<[string, () => void]>([
    ["still being typed", () => type("Name of property 2", "stage")],
    ["only just left", () => enter("Name of property 2", "stage")],
  ])("takes the values of a name %s when Settings closes, saved once", (_what, edit) => {
    saves = 0;
    edit();
    tab.hide();
    vi.runAllTimers();
    expect(saves).toBe(1);
    expect(labels(1)).toEqual(["alpha", "beta", "Option 3"]);
  });

  it.each<[string, string, string]>([
    ["label", "Label of option 1 of property 2", "finished"],
    ["color", "Color of option 1 of property 2", "#00ff00"],
  ])("shows the new options at once when a %s is typed into a replaced one, and still fills the next name", (_what, field, value) => {
    enter("Name of property 2", "stage");
    control(field).focus();
    type(field, value);
    expect(control(field).value).toBe(field.startsWith("Label") ? "alpha" : "#880e4f");
    expect(screen.focused).toBe(control(field));
    vi.runAllTimers();
    expect(labels(1)).toEqual(["alpha", "beta", "Option 3"]);
    expect(colors(1)).toEqual(["#880e4f", "#fa206c", "#ffbad2"]);
    rename("status");
    expect(labels(1)).toEqual(["done", "open", "Option 3"]);
  });

  it("neither saves nor redraws a label that is still being typed when a rename brings other options", () => {
    const field = "Label of option 1 of property 1";
    enter("Name of property 2", "stage");
    type(field, "half");
    const typedIn = control(field);
    vi.runAllTimers();
    expect(control(field)).toBe(typedIn);
    expect([labels(0)?.[0], labels(1)]).toEqual(["0 - top", ["alpha", "beta", "Option 3"]]);
    // Typing the old label back gives no change event when the field is left.
    type(field, "0 - top");
    tab.containerEl.dispatchEvent(new Event("focusout"));
    vi.runAllTimers();
    expect(control("Label of option 1 of property 2").value).toBe("alpha");
  });

  it("shows the new options once a label is left blank, which stays unsaved with its error", () => {
    const field = "Label of option 1 of property 1";
    enter("Name of property 2", "stage");
    type(field, "");
    vi.runAllTimers();
    expect(control("Label of option 1 of property 2").value).toBe("done");
    control(field).dispatchEvent(new Event("change"));
    tab.containerEl.dispatchEvent(new Event("focusout"));
    vi.runAllTimers();
    expect(control("Label of option 1 of property 2").value).toBe("alpha");
    expect([control(field).value, errors()]).toEqual(["", ["Enter a label."]]);
    expect(labels(0)?.[0]).toBe("0 - top");
  });

  it("keeps the values of the new name when Settings closes with an invalid label", async () => {
    enter("Name of property 2", "stage");
    type("Label of option 1 of property 1", "");
    tab.hide();
    await Promise.resolve();
    expect(names()).toEqual(["priority", "stage"]);
    expect(labels(1)).toEqual(["alpha", "beta", "Option 3"]);
    expect(control("Label of option 1 of property 2").value).toBe("alpha");
  });

  it("keeps focus on a delete button pressed for a replaced option", () => {
    enter("Name of property 2", "stage");
    control("Delete option 1 of property 2").focus();
    click("Delete option 1 of property 2");
    expect(screen.focused).toBe(control("Delete option 1 of property 2"));
    click("Delete option 1 of property 2");
    expect(labels(1)).toEqual(["beta", "Option 3"]);
  });

  it.each<[string, () => void]>([
    ["renamed", () => enter("Label of option 1 of property 2", "finished")],
    ["recolored", () => enter("Color of option 1 of property 2", "#00ff00")],
    [
      "recolored by hand like another sequence",
      () => ["#6e2c46", "#c67389", "#f5ccd8"].forEach((color, i) => enter(`Color of option ${i + 1} of property 2`, color)),
    ],
    ["moved", () => click("Move option 1 of property 2 down")],
    ["deleted", () => click("Delete option 1 of property 2")],
    ["added", () => click("Add option to property 2")],
  ])("keeps its options when it's renamed after one was %s", (_what, edit) => {
    edit();
    const kept = structuredClone(host.settings.properties[1]?.options);
    rename("stage");
    rename("elsewhere");
    expect(host.settings.properties[1]).toEqual({ name: "elsewhere", options: kept });
  });

  it.each(
    [
      { button: "Add option to property 2", expected: ["alpha", "beta", "Option 3", "New option"] },
      { button: "Delete option 1 of property 2", expected: ["alpha", "beta", "Option 3"] },
      { button: "Move option 1 of property 2 down", expected: ["alpha", "beta", "Option 3"] },
      { button: "Delete option 1 of property 1", expected: ["alpha", "beta", "Option 3"] },
    ].flatMap((row) => [
      { ...row, when: "only just left", edit: enter },
      // On a phone or tablet, a tap can come before the field's change event.
      { ...row, when: "still in use", edit: type },
    ]),
  )("takes the values of a name $when when '$button' is pressed", ({ button, expected, edit }) => {
    edit("Name of property 2", "stage");
    click(button);
    vi.runAllTimers();
    expect(labels(1)).toEqual(expected);
    expect(control("Label of option 1 of property 2").value).toBe("alpha");
    expect(labels(0)).toHaveLength(button.endsWith("property 1") ? 5 : 6);
  });

  it("doesn't lose the click of a button held down while the new options wait to be shown", () => {
    enter("Name of property 2", "stage");
    const release = hold("Add option to property 2");
    vi.runAllTimers();
    release();
    vi.runAllTimers();
    expect(labels(1)).toEqual(["alpha", "beta", "Option 3", "New option"]);
    expect(screen.focused).toBe(control("Label of option 4 of property 2"));
  });

  it.each(["Color sequence of property 2", "Color of option 1 of property 1"])(
    "keeps '%s' on screen while it's in use, and shows the new options once it's left",
    (label) => {
      enter("Name of property 2", "stage");
      const used = control(label);
      used.dispatchEvent(new Event("focus"));
      vi.runAllTimers();
      expect(control(label)).toBe(used);
      tab.containerEl.dispatchEvent(new Event("focusout"));
      vi.runAllTimers();
      expect(control("Label of option 1 of property 2").value).toBe("alpha");
    },
  );

  it("shows the new options when the swatch of a replaced one is pressed", () => {
    enter("Name of property 2", "stage");
    control("Color of option 1 of property 2").dispatchEvent(new Event("focus"));
    vi.runAllTimers();
    expect(control("Label of option 1 of property 2").value).toBe("alpha");
  });

  it.each(["pointerup", "pointercancel", "blur"])("shows the new options after a press that ends with %s and no click", (end) => {
    enter("Name of property 2", "stage");
    hold("Add option to property 2");
    vi.runAllTimers();
    expect(control("Label of option 1 of property 2").value).toBe("done");
    tab.containerEl.win.dispatchEvent(new Event(end));
    vi.runAllTimers();
    expect(control("Label of option 1 of property 2").value).toBe("alpha");
    expect(labels(1)).toEqual(["alpha", "beta", "Option 3"]);
  });

  it.each(["the old Delete", "empty space"])("drops the click of a tap on %s that a redraw overtook, but not the next one", (place) => {
    enter("Name of property 2", "stage");
    press(place === "empty space" ? null : control("Delete option 1 of property 2"));
    tab.containerEl.win.dispatchEvent(new Event("pointerup"));
    vi.runAllTimers();
    clickThrough("Delete option 1 of property 2");
    expect(labels(1)).toEqual(["alpha", "beta", "Option 3"]);
    clickThrough("Delete option 1 of property 2");
    expect(labels(1)).toEqual(["beta", "Option 3"]);
    hold("Delete option 1 of property 2")();
    expect(labels(1)).toEqual(["Option 3"]);
  });

  it.each([
    ["a right-click", { button: 2 }],
    ["a second finger", { isPrimary: false }],
  ])("still drops that click when %s comes before it", (_, pointer) => {
    enter("Name of property 2", "stage");
    press(null);
    vi.runAllTimers();
    press(null, pointer);
    clickThrough("Delete option 1 of property 2");
    expect(labels(1)).toEqual(["alpha", "beta", "Option 3"]);
  });

  it("keeps the click of a key press after a button was redrawn under the pointer, and still drops the tap's", () => {
    enter("Name of property 2", "stage");
    hold("Delete option 1 of property 2");
    tab.containerEl.win.dispatchEvent(new Event("pointercancel"));
    vi.runAllTimers();
    clickThrough("Delete option 1 of property 2", 0);
    expect(labels(1)).toEqual(["beta", "Option 3"]);
    clickThrough("Delete option 1 of property 2");
    expect(labels(1)).toEqual(["beta", "Option 3"]);
  });

  it("doesn't let a right-click hold up the new options", () => {
    enter("Name of property 2", "stage");
    hold("Add option to property 2", { button: 2 });
    vi.runAllTimers();
    expect(control("Label of option 1 of property 2").value).toBe("alpha");
  });

  it("leaves the options of a property that isn't new alone when it's renamed", () => {
    const kept = labels(0);
    enter("Name of property 1", "stage");
    vi.runAllTimers();
    expect(names()).toEqual(["stage", "status"]);
    expect(labels(0)).toEqual(kept);
  });

  it("keeps its options when it's renamed after Settings was closed", async () => {
    tab.hide();
    await Promise.resolve();
    rename("stage");
    expect(labels(1)).toEqual(["done", "open", "Option 3"]);
  });
});

describe("Allow multiple values", () => {
  const TOGGLE = "Allow multiple values for property 2";
  const property = () => host.settings.properties[1];
  const flip = () => {
    click(TOGGLE);
    vi.runAllTimers();
  };
  beforeEach(() => {
    vi.useFakeTimers();
    notes = [{ status: ["eng", "product"], stage: ["b", "a"] }, { status: ["product", "ops"], stage: "c" }, { status: "eng" }];
    click("Add property");
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fills a new property with whole lists while off, and with their items while on", () => {
    expect(labels(1)?.sort()).toEqual(["[eng, product]", "[product, ops]", "eng"]);
    expect(control(TOGGLE).value).toBe("false");

    control(TOGGLE).focus();
    flip();
    expect(screen.focused).toBe(control(TOGGLE));
    expect(property()?.multi).toBe(true);
    expect(labels(1)).toEqual(["eng", "ops", "product"]);
    expect(pillColors().slice(6)).toEqual(["#880e4f", "#fa206c", "#ffbad2"]);
    expect(control("Label of option 2 of property 2").value).toBe("ops");
    expect([control(TOGGLE).value, errors()]).toEqual(["true", []]);

    flip();
    expect(property()).not.toHaveProperty("multi");
    expect(labels(1)?.sort()).toEqual(["[eng, product]", "[product, ops]", "eng"]);
  });

  it("stays on for the values of the next name", () => {
    flip();
    enter("Name of property 2", "stage");
    vi.runAllTimers();
    expect(labels(1)).toEqual(["a", "b", "c"]);
  });

  it("takes the click that leaves a changed name, though new options wait to be shown", () => {
    press(control(TOGGLE));
    enter("Name of property 2", "stage");
    vi.runAllTimers();
    tab.containerEl.win.dispatchEvent(new Event("pointerup"));
    clickThrough(TOGGLE);
    vi.runAllTimers();
    expect(property()?.multi).toBe(true);
    expect(labels(1)).toEqual(["a", "b", "c"]);
  });

  it("keeps edited options, and saves only once none is a whole list", () => {
    enter("Label of option 3 of property 2", "design");
    const kept = labels(1);
    flip();
    const listProblems = errors();
    expect(listProblems.length).toBeGreaterThan(0);
    expect(new Set(listProblems)).toEqual(new Set(["Add each item as its own option, without the brackets."]));
    expect(property()).not.toHaveProperty("multi");

    flip();
    expect([errors(), labels(1)]).toEqual([[], kept]);
    flip();
    kept?.forEach((label, i) => enter(`Label of option ${i + 1} of property 2`, label.replace(/^\[|\]$/g, "")));
    expect(errors()).toEqual([]);
    expect(property()?.multi).toBe(true);
  });

  it("shows newer settings once switching back undoes the only unsaved edit, and keeps focus", () => {
    enter("Label of option 1 of property 1", "[a, b]");
    const FIRST = "Allow multiple values for property 1";
    click(FIRST);
    expect(errors()).not.toEqual([]);
    const newer = structuredClone(host.settings);
    newer.properties[1]!.options[0]!.label = "newer";
    host.settings = newer;
    tab.settingsChanged();
    expect(control("Label of option 1 of property 2").value).not.toBe("newer");
    control(FIRST).focus();
    click(FIRST);
    expect(control("Label of option 1 of property 2").value).toBe("newer");
    expect(screen.focused).toBe(control(FIRST));
  });

  it("leaves the options of a property that isn't new alone", () => {
    const kept = labels(0);
    click("Allow multiple values for property 1");
    vi.runAllTimers();
    expect(host.settings.properties[0]?.multi).toBe(true);
    expect(labels(0)).toEqual(kept);
  });
});

describe("undo reset", () => {
  const custom: DropdownPropertiesSettings = {
    properties: [
      { name: "stage", options: [option("Now", "#00ff00"), option("Later", "#111111")] },
      { name: "area", options: [option("A", "#222222")] },
    ],
  };
  beforeEach(() => open(custom));

  it("is offered only after a confirmed reset, and brings back every property once", () => {
    expect(canUndoReset()).toBe(false);
    click("Reset to defaults");
    tab.update();
    expect(canUndoReset()).toBe(false);
    expect(host.settings).toEqual(custom);

    reset();
    expect(host.settings).toEqual(DEFAULT_SETTINGS);
    click("Undo reset");
    expect(host.settings).toEqual(custom);
    expect(pillColors()).toEqual(["#00ff00", "#111111", "#222222"]);
    expect(screen.focused).toBe(control("Name of property 1"));
    expect(canUndoReset()).toBe(false);
  });

  it("survives closing Settings, later edits and a second reset of the defaults", async () => {
    reset();
    tab.hide();
    await Promise.resolve();
    reset();
    enter("Name of property 1", "urgency");
    click("Undo reset");
    expect(host.settings).toEqual(custom);
  });

  it("brings back labels from an earlier version that can't be saved now", () => {
    const earlier = { properties: [{ name: "teams", options: [option("[eng,product]", "#111111"), option("[eng, product]", "#222222")] }] };
    open(earlier);
    reset();
    expect(names()).toEqual(["priority"]);
    click("Undo reset");
    expect(host.settings).toEqual(earlier);
  });

  it("goes back to the latest reset that discarded something", () => {
    reset();
    enter("Name of property 1", "urgency");
    reset();
    click("Undo reset");
    expect(names()).toEqual(["urgency"]);
  });

  it("brings back the last valid settings when the reset also dropped an invalid edit", () => {
    enter("Name of property 1", "");
    reset();
    click("Undo reset");
    expect(host.settings).toEqual(custom);
    expect(errors()).toEqual([]);
  });

  it("replaces an invalid edit made since, and brings back no properties too", () => {
    open({ properties: [] });
    reset();
    enter("Name of property 1", "");
    click("Undo reset");
    expect(host.settings).toEqual({ properties: [] });
    expect(screen.names[0]).toBe("No properties");
    expect(screen.focused).toBe(control("Add property"));
  });

  it("replaces settings that something else changed since", () => {
    reset();
    host.settings = { properties: [] };
    click("Undo reset");
    expect(host.settings).toEqual(custom);
  });
});

describe("color sequences", () => {
  it("recolor the previews and color inputs of that property only", () => {
    click("Add property");
    const second = pillColors().slice(6);
    enter("Color sequence of property 1", "dusty-rose");
    expect(pillColors()).toEqual(["#6e2c46", "#944663", "#b4637a", "#d78298", "#ea9ab2", "#f5ccd8", ...second]);
    expect(control("Color of option 2 of property 1").value).toBe("#944663");
    expect(host.settings.properties[0]?.options[1]).toEqual(option("1 - Highest", "#944663"));
  });

  it("show Custom for any other color, live, and the sequence again once it matches", () => {
    type("Color of option 1 of property 1", "#00ff00");
    expect(control("Color sequence of property 1").value).toBe("custom");
    expect(control("Custom").hidden).toBe(false);
    expect(pillColors()[0]).toBe("#00ff00");
    expect(saves).toBe(0);
    enter("Color of option 1 of property 1", "#00ff00");
    expect(host.settings.properties[0]?.options[0]?.color).toBe("#00ff00");

    enter("Color of option 1 of property 1", "#ad1457");
    expect(control("Color sequence of property 1").value).toBe("classic-pink");
    expect(control("Custom").hidden).toBe(true);
  });

  it("follow added, deleted and moved options", () => {
    const sequence = () => control("Color sequence of property 1").value;
    click("Move option 1 of property 1 down");
    expect(sequence()).toBe("custom");
    click("Move option 2 of property 1 up");
    expect(sequence()).toBe("classic-pink");
    click("Delete option 6 of property 1");
    expect(sequence()).toBe("custom");
    enter("Color sequence of property 1", "hot-magenta");
    expect(sequence()).toBe("hot-magenta");
    click("Add option to property 1");
    expect(sequence()).toBe("custom");
  });

  it("keep later edits: a label typed after a recolor is saved with the new color", () => {
    enter("Color sequence of property 1", "coral-blossom");
    enter("Label of option 1 of property 1", "Now");
    expect(host.settings.properties[0]?.options[0]).toEqual(option("Now", "#9c1f4b"));
  });
});

describe("options", () => {
  beforeEach(() => {
    open({ properties: [DEFAULT_SETTINGS.properties, [{ name: "size", options: [option("S", "#111111"), option("L", "#eeeeee")] }]].flat() });
  });

  it("are added, moved and deleted within their own property", () => {
    click("Add option to property 2");
    expect(labels(1)).toEqual(["S", "L", "New option"]);
    expect(screen.focused).toBe(control("Label of option 3 of property 2"));
    expect(screen.selected).toBe(control("Label of option 3 of property 2"));

    click("Move option 3 of property 2 up");
    expect(labels(1)).toEqual(["S", "New option", "L"]);
    expect(screen.focused).toBe(control("Move option 2 of property 2 up"));
    click("Move option 2 of property 2 up");
    // Already first, so its "up" button is disabled.
    expect(screen.focused).toBe(control("Move option 1 of property 2 down"));

    click("Delete option 1 of property 2");
    click("Delete option 1 of property 2");
    expect(labels(1)).toEqual(["L"]);
    expect(control("Delete option 1 of property 2").disabled).toBe(true);
    expect(labels(0)).toHaveLength(6);
  });

  it.each(["Move option 1 of property 2 down", "Delete option 1 of property 2", "Add property"])(
    "ignore a held Enter on %j, which would press again after focus moves",
    (label) => {
      const press = (repeat: boolean) => {
        const event = Object.assign(new Event("keydown", { cancelable: true }), { key: "Enter", repeat });
        control(label).dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(press(false)).toBe(false);
      expect(press(true)).toBe(true);
    },
  );

  it("with a blank or duplicate label block every save until fixed", () => {
    enter("Label of option 1 of property 2", "L");
    expect(errors()).toEqual(Array(2).fill("Another option already has this label."));
    enter("Label of option 1 of property 2", "");
    expect(errors()).toEqual(["Enter a label."]);
    enter("Name of property 1", "urgency");
    expect(saves).toBe(0);

    enter("Label of option 1 of property 2", "XS");
    expect(names()).toEqual(["urgency", "size"]);
    expect(labels(1)).toEqual(["XS", "L"]);
  });
});

describe("leaving the tab", () => {
  it("saves a valid edit whose field was never left", () => {
    type("Name of property 1", "stage");
    tab.hide();
    expect(names()).toEqual(["stage"]);
  });

  it("drops an invalid edit", async () => {
    enter("Name of property 1", "");
    tab.hide();
    await Promise.resolve();
    expect(saves).toBe(0);
    expect(control("Name of property 1").value).toBe("priority");
    expect(errors()).toEqual([]);
  });

  it("keeps settings that something else changed meanwhile", async () => {
    host.settings = { properties: [{ name: "area", options: [option("A", "#111111")] }] };
    tab.hide();
    await Promise.resolve();
    expect(saves).toBe(0);
    expect(names()).toEqual(["area"]);
    expect(control("Name of property 1").value).toBe("area");
  });
});

it("shows settings that something else changed at once, so the next edit keeps them", () => {
  click("Add property");
  const [priority, status] = structuredClone(host.settings.properties);
  if (!priority || !status) throw new Error("expected two properties");
  status.options = [option("Open", "#111111")];
  void host.applySettings({ properties: [priority, status] });
  expect(control("Label of option 1 of property 2").value).toBe("Open");

  click("Add option to property 1");
  expect(labels(0)).toHaveLength(7);
  expect(labels(1)).toEqual(["Open"]);
});

it("keeps unsaved edits when something else changes the settings", () => {
  enter("Name of property 1", "");
  void host.applySettings({ properties: [] });
  expect(control("Name of property 1").value).toBe("");
  enter("Name of property 1", "stage");
  expect(names()).toEqual(["stage"]);
});

it("shows settings that something else changed once the unsaved edit is undone and its field left", () => {
  type("Name of property 1", "");
  void host.applySettings({ properties: [{ name: "priority", options: [option("Elsewhere", "#111111")] }] });
  type("Name of property 1", "priority");
  expect(control("Label of option 1 of property 1").value).toBe("0 - top");
  tab.containerEl.dispatchEvent(new Event("focusout"));
  expect(control("Label of option 1 of property 1").value).toBe("Elsewhere");

  click("Add option to property 1");
  expect(labels(0)).toEqual(["Elsewhere", "New option"]);
});

it("shows settings that something else changed when it redraws, unless there are unsaved edits", () => {
  host.settings = { properties: [] };
  tab.update();
  expect(screen.names[0]).toBe("No properties");

  open();
  enter("Name of property 1", "");
  host.settings = { properties: [] };
  tab.update();
  expect(control("Name of property 1").value).toBe("");
});
