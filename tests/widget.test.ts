import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import DropdownPropertiesPlugin from "../src/main";
import { DEFAULT_PRIORITY_OPTIONS, type DropdownProperty } from "../src/options";
import type { DropdownPropertiesSettings } from "../src/settings";
import { installDropdownWidget, WIDGET_TYPE } from "../src/widget";

const { notices, menus, FakeMenu } = vi.hoisted(() => {
  const menus: FakeMenu[] = [];
  /** `title` is an element for a colored pill, a string for a plain item. */
  interface FakeItem {
    title?: string | { children: { text: string; dataset: Record<string, string> }[] };
    icon?: string;
    checked?: boolean;
    click(): void;
  }
  /** A dropdown that records whether it's open and what's in it. */
  class FakeMenu {
    open = false;
    readonly items: (FakeItem | "separator")[] = [];
    private hidden = () => {};
    setUseNativeMenu(): this {
      return this;
    }
    onHide(callback: () => void): void {
      this.hidden = callback;
    }
    addSeparator(): this {
      this.items.push("separator");
      return this;
    }
    addItem(build: (item: object) => void): this {
      const made: FakeItem = { click: () => {} };
      const set = (change: Partial<FakeItem>) => {
        Object.assign(made, change);
        return item;
      };
      const item = {
        setTitle: (title: FakeItem["title"]) => set({ title }),
        setIcon: (icon: string) => set({ icon }),
        setChecked: (checked: boolean) => set({ checked }),
        onClick: (click: () => void) => set({ click }),
      };
      build(item);
      this.items.push(made);
      return this;
    }
    showAtPosition(): this {
      this.open = true;
      menus.push(this);
      return this;
    }
    hide(): this {
      this.open = false;
      this.hidden();
      return this;
    }
    /** What a reader sees: `[label]` for a pill, plain text for a plain item, `---` for a separator. */
    get shown(): string[] {
      return this.items.map((item) => {
        if (item === "separator") return "---";
        return typeof item.title === "string" ? item.title : `[${item.title?.children[0]?.text}]`;
      });
    }
    /** Clicks the item that `shown` lists as `text`. Works on a closed menu too, like a click already on its way. */
    pick(text: string): void {
      const item = this.items[this.shown.indexOf(text)];
      if (!item || item === "separator") throw new Error(`no menu item ${text}`);
      item.click();
    }
  }
  return { notices: [] as string[], menus, FakeMenu };
});
vi.mock("obsidian", () => ({
  Menu: FakeMenu,
  Notice: class {
    constructor(message: string) {
      notices.push(message);
    }
    hide(): void {}
  },
  Plugin: class {
    constructor(readonly app: App) {}
  },
  PluginSettingTab: class {},
  ConfirmationModal: class {},
  ButtonComponent: class {},
}));

beforeEach(() => {
  notices.length = 0;
  menus.length = 0;
  fakeDocument.scrollListeners.clear();
  vi.stubGlobal("createDiv", () => ({}));
  vi.stubGlobal("createFragment", (build: (frag: FakeElement) => void) => {
    const frag = new FakeElement();
    build(frag);
    return frag;
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

/** The document of every fake element. Scrolls don't bubble, so only its capture listeners hear one inside it. */
class FakeDocument {
  readonly scrollListeners = new Set<(evt: object) => void>();
  addEventListener(type: string, listener: (evt: object) => void, options?: { capture?: boolean }): void {
    if (type === "scroll" && options?.capture) this.scrollListeners.add(listener);
  }
  removeEventListener(type: string, listener: (evt: object) => void, options?: { capture?: boolean }): void {
    if (type === "scroll" && options?.capture) this.scrollListeners.delete(listener);
  }
  /** Scrolls something in the document that does or doesn't hold the pill. */
  scroll(holdsPill: boolean): void {
    for (const listener of this.scrollListeners) listener({ target: { contains: () => holdsPill } });
  }
}
const fakeDocument = new FakeDocument();

/** The parts of an Obsidian element that a pill uses. */
class FakeElement extends EventTarget {
  isConnected = true;
  readonly doc = fakeDocument;
  readonly dataset: Record<string, string> = {};
  readonly classes = new Set<string>();
  readonly styles: Record<string, string> = {};
  text = "";
  title = "";
  readonly style = {
    setProperty: (name: string, value: string) => {
      this.styles[name] = value;
    },
    removeProperty: (name: string) => {
      delete this.styles[name];
    },
  };
  children: FakeElement[] = [];
  createSpan(): FakeElement {
    const child = new FakeElement();
    this.children.push(child);
    return child;
  }
  empty(): void {
    this.text = "";
    for (const child of this.children) child.isConnected = false;
    this.children = [];
  }
  addClass(name: string): void {
    this.classes.add(name);
  }
  removeClass(name: string): void {
    this.classes.delete(name);
  }
  setText(text: string): void {
    this.text = text;
  }
  removeAttribute(name: "title"): void {
    this[name] = "";
  }
  getBoundingClientRect() {
    return { left: 0, bottom: 0 };
  }
}

interface ResultClasses {
  Base: new () => object;
  Text: new () => object;
  Checkbox: new () => object;
}

/** Render results as in Obsidian 1.15: a shared base class, and one class per type. */
function results(): ResultClasses {
  class Base {
    focus(): void {
      this.onFocus();
    }
    onFocus(): void {}
  }
  class Text extends Base {
    setValue(): void {}
    commit(): void {}
  }
  class Checkbox extends Base {
    setValue(): void {}
  }
  return { Base, Text, Checkbox };
}

const priority: DropdownProperty = { name: "priority", options: [...DEFAULT_PRIORITY_OPTIONS] };
const status: DropdownProperty = {
  name: "Status",
  options: [
    { label: "open", color: "#d81b60" },
    { label: "Clear", color: "#f8bbd0" },
  ],
};

function appWith({ Text, Checkbox }: Omit<ResultClasses, "Base">) {
  const widget = (type: string, render: () => object) => ({ type, name: () => type, icon: "", validate: () => true, render });
  const text = widget("text", () => new Text());
  const checkbox = widget("checkbox", () => new Checkbox());
  const trigger = vi.fn<(event: string, key: string) => void>();
  const manager = {
    registeredTypeWidgets: { text, checkbox },
    getTypeInfo(_key: string, value?: unknown) {
      const native = typeof value === "boolean" ? checkbox : text;
      return { expected: native, inferred: native };
    },
    trigger,
  };
  /** The Properties rows of an open note. */
  const rows: { valueEl: FakeElement; entry: { value: unknown } }[] = [];
  const views = [{}, { metadataEditor: { rendered: rows } }];
  const workspace = {
    on: () => ({}),
    offref: () => {},
    iterateAllLeaves: (visit: (leaf: object) => void) => views.forEach((view) => visit({ view })),
  };
  const app = { metadataTypeManager: manager, workspace } as unknown as App;
  const widgetFor = (value: unknown, key = "priority") => manager.getTypeInfo(key, value).inferred;
  return {
    app,
    rows,
    manager,
    widgetFor,
    typeOf: (value: unknown, key?: string) => widgetFor(value, key).type,
    /** The keys that Obsidian was told to render again since the last call. */
    changedKeys: () => trigger.mock.calls.splice(0).map(([event, key]) => `${event} ${key}`),
  };
}

type FakeApp = ReturnType<typeof appWith>;

const install = (app: App, ...properties: DropdownProperty[]) =>
  installDropdownWidget({ app, settings: { properties: properties.length ? properties : [priority] } });
const addMethod = (target: new () => object, name: string): void => {
  Object.defineProperty(target.prototype, name, { value: () => {}, configurable: true });
};

/** Renders `value` into `el` as Obsidian would. `open` clicks the pill and returns its dropdown. */
function renderInto(el: FakeElement, { widgetFor }: FakeApp, value: unknown, key = "priority") {
  const render = widgetFor(value, key).render as unknown as (
    el: FakeElement,
    value: unknown,
    context: object,
  ) => { finishPopoverEdit(): void; setValue(value: unknown): void };
  const onChange = vi.fn();
  const pill = render(el, value, { key, onChange });
  const pillEl = el.children.at(-1);
  if (!pillEl) throw new Error("no pill");
  const open = () => {
    pillEl.dispatchEvent(new Event("click"));
    const menu = menus.at(-1);
    if (!menu?.open) throw new Error("no menu");
    return menu;
  };
  return { pill, pillEl, onChange, open };
}

/** Installs the plugin and renders one value. */
function renderValue(value: unknown, property = priority) {
  const app = appWith(results());
  const uninstall = install(app.app, property);
  return { uninstall, ...renderInto(new FakeElement(), app, value, property.name.toLowerCase()) };
}

describe("a pill", () => {
  it("shows an option in its color, with readable text", () => {
    const { pillEl } = renderValue("2 - High");
    expect(pillEl.classes).toContain("dropdown-pill");
    expect(pillEl.dataset.dropdownKind).toBe("option");
    expect(pillEl.styles).toEqual({ "--dropdown-bg": "#ec407a", "--dropdown-fg": "#000000" });
    expect(pillEl.text).toBe("2 - High");
    expect(pillEl.title).toBe("priority: 2 - High. Click to change.");
  });

  it("drops the option's color for a value that has none", () => {
    const { pill, pillEl } = renderValue("2 - High");
    pill.setValue("urgent");
    expect(pillEl.dataset.dropdownKind).toBe("unknown");
    expect(pillEl.styles).toEqual({});
    expect(pillEl.title).toBe('"urgent" doesn\'t match any of the 6 options for priority. Click to pick one.');
    pill.setValue(null);
    expect(pillEl.dataset.dropdownKind).toBe("empty");
    expect(pillEl.styles).toEqual({});
    expect(pillEl.text).toBe("Pick priority");
    expect(pillEl.title).toBe("No priority set. Click to pick an option.");
  });
});

describe("a true or false value", () => {
  it.each([true, false])("shows %s as unmatched, and changes only when an option is picked", (value) => {
    const { pillEl, onChange, open } = renderValue(value);
    expect(pillEl.dataset.dropdownKind).toBe("unknown");
    expect(pillEl.text).toBe(String(value));

    const menu = open();
    expect(onChange).not.toHaveBeenCalled();

    menu.pick("[2 - High]");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("2 - High");
    expect(pillEl.dataset.dropdownKind).toBe("option");
  });
});

describe("picking an option", () => {
  it.each<[string, unknown]>([
    ["2", 2],
    ["0", 0],
    ["-1", -1],
    ["true", "true"],
    ["false", "false"],
    ["007", "007"],
    ["-0", "-0"],
    ["1e3", "1e3"],
    ["2.5", "2.5"],
    [" 2", " 2"],
    ["9007199254740992", "9007199254740992"],
  ])("labelled %j writes %j", (label, written) => {
    const { pillEl, onChange, open } = renderValue("open", { name: "score", options: [{ label, color: "#ad1457" }] });
    open().pick(`[${label}]`);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(written);
    expect(pillEl.dataset.dropdownKind).toBe("option");
    expect(open().items[0]).toMatchObject({ checked: true });
  });
});

describe("an option that is a whole list", () => {
  const teams: DropdownProperty = {
    name: "teams",
    options: [
      { label: "[eng, product]", color: "#ad1457" },
      { label: "eng", color: "#f8bbd0" },
    ],
  };

  it("shows a note's list as one pill", () => {
    const { pillEl, open } = renderValue(["eng", "product"], teams);
    expect([...pillEl.classes]).toEqual(["dropdown-pill"]);
    expect(pillEl.text).toBe("[eng, product]");
    expect(pillEl.styles["--dropdown-bg"]).toBe("#ad1457");
    expect(open().items.slice(0, 2)).toMatchObject([{ checked: true }, { checked: false }]);
  });

  it("writes the list when picked", () => {
    const { pillEl, onChange, open } = renderValue("eng", teams);
    open().pick("[[eng, product]]");
    expect(onChange).toHaveBeenCalledExactlyOnceWith(["eng", "product"]);
    expect(pillEl.dataset.dropdownKind).toBe("option");
  });
});

describe("a property with multiple values", () => {
  const teams: DropdownProperty = {
    name: "teams",
    multi: true,
    options: [
      { label: "eng", color: "#ad1457" },
      { label: "product", color: "#f8bbd0" },
      { label: "design", color: "#ec407a" },
    ],
  };
  const shown = (el: FakeElement) => el.children.map(({ text, dataset }) => `${dataset.dropdownKind} ${text}`);
  const checked = (menu: InstanceType<typeof FakeMenu>) => menu.items.map((item) => item !== "separator" && item.checked === true);

  it("shows a pill for each item, with unmatched ones marked", () => {
    const { pillEl } = renderValue(["product", "ops", "eng", "", "  "], teams);
    expect([...pillEl.classes]).toEqual(["dropdown-pill-list"]);
    expect(pillEl.dataset).toEqual({});
    expect(shown(pillEl)).toEqual(["option product", "unknown ops", "option eng", 'unknown ""', 'unknown "  "']);
    expect(pillEl.children.map(({ styles }) => styles["--dropdown-bg"])).toEqual(["#f8bbd0", undefined, "#ad1457", undefined, undefined]);
    expect(pillEl.title).toBe("teams: product, ops, eng, ,   . Click to change.");
    expect(pillEl.children.map(({ title }) => title)).toEqual(["", "", "", "", ""]);
  });

  it("switches between one empty pill and a list of pills, leaving nothing of the other", () => {
    const { pill, pillEl, open } = renderValue(null, teams);
    expect([[...pillEl.classes], pillEl.text]).toEqual([["dropdown-pill"], "Pick teams"]);
    expect(open().shown).not.toContain("Clear");
    pill.setValue("eng");
    expect([[...pillEl.classes], pillEl.text, shown(pillEl)]).toEqual([["dropdown-pill-list"], "", ["option eng"]]);
    pill.setValue([]);
    expect([[...pillEl.classes], pillEl.text, shown(pillEl)]).toEqual([["dropdown-pill"], "Pick teams", []]);
  });

  it("checks every selected option, and turns options on and off while keeping unmatched items", () => {
    const { pillEl, onChange, open } = renderValue(["ops", "eng"], teams);
    let menu = open();
    expect(menu.shown).toEqual(["[eng]", "[product]", "[design]", "---", "Clear"]);
    expect(checked(menu)).toEqual([true, false, false, false, false]);

    menu.pick("[design]");
    expect(onChange).toHaveBeenLastCalledWith(["ops", "eng", "design"]);
    menu = open();
    expect(checked(menu)).toEqual([true, false, true, false, false]);
    menu.pick("[eng]");
    expect(onChange).toHaveBeenLastCalledWith(["ops", "design"]);
    expect(shown(pillEl)).toEqual(["unknown ops", "option design"]);
    open().pick("Clear");
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(pillEl.dataset.dropdownKind).toBe("empty");
  });

  it("toggles the row's current list when Obsidian kept a focused pill after the note changed", () => {
    const app = appWith(results());
    install(app.app, teams);
    const el = new FakeElement();
    const { pillEl, onChange, open } = renderInto(el, app, ["eng"], "teams");
    app.rows.push({ valueEl: new FakeElement(), entry: { value: ["other row"] } }, { valueEl: el, entry: { value: ["eng", "ops"] } });
    const menu = open();
    expect(shown(pillEl)).toEqual(["option eng", "unknown ops"]);
    menu.pick("[design]");
    expect(onChange).toHaveBeenCalledExactlyOnceWith(["eng", "ops", "design"]);
  });

  it("writes nothing when the note changes while the menu is open, and shows the new list", () => {
    const app = appWith(results());
    install(app.app, teams);
    const el = new FakeElement();
    const { pillEl, onChange, open } = renderInto(el, app, ["eng"], "teams");
    const row = { valueEl: el, entry: { value: ["eng"] } };
    app.rows.push(row);
    const menu = open();
    row.entry = { value: ["eng", "ops"] };
    menu.pick("[design]");
    expect(onChange).not.toHaveBeenCalled();
    expect(shown(pillEl)).toEqual(["option eng", "unknown ops"]);
  });

  it.each([
    ["null became .nan", ["eng", null], ["eng", NaN]],
    ["text became a number", ["eng", "2"], ["eng", 2]],
  ])("writes nothing when %s while the menu is open", (_, before, after) => {
    const app = appWith(results());
    install(app.app, teams);
    const el = new FakeElement();
    const { onChange, open } = renderInto(el, app, before, "teams");
    const row = { valueEl: el, entry: { value: before as unknown[] } };
    app.rows.push(row);
    const menu = open();
    row.entry = { value: after };
    menu.pick("[design]");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("opens and writes on a list that contains itself", () => {
    const loop: unknown[] = ["eng"];
    loop.push(loop);
    const app = appWith(results());
    install(app.app, teams);
    const el = new FakeElement();
    const { onChange, open } = renderInto(el, app, ["eng"], "teams");
    app.rows.push({ valueEl: el, entry: { value: loop } });
    open().pick("[design]");
    expect(onChange).toHaveBeenCalledExactlyOnceWith(["eng", loop, "design"]);
  });

  it("names a long option in full in the list's tooltip", () => {
    const label = "x".repeat(300);
    const { pillEl } = renderValue([label, "ops"], { name: "teams", multi: true, options: [{ label, color: "#ad1457" }] });
    expect(pillEl.title).toBe(`teams: ${label}, ops. Click to change.`);
  });

  it("writes null when the last option is turned off", () => {
    const { onChange, open } = renderValue(["eng"], teams);
    open().pick("[eng]");
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("writes nothing from a menu that was open when the value changed", () => {
    const { pill, onChange, open } = renderValue(["eng"], teams);
    const menu = open();
    pill.setValue(["product"]);
    menu.pick("[design]");
    menu.pick("Clear");
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("configured properties", () => {
  it("get pills whatever the case of the key; other keys and calls without a value stay native", () => {
    const { app, manager, typeOf } = appWith(results());
    install(app, priority, status);
    expect(["priority", "Priority", "status", "STATUS"].map((key) => typeOf("x", key))).toEqual(Array(4).fill(WIDGET_TYPE));
    expect(typeOf("x", "owner")).toBe("text");
    expect(typeOf("x", "")).toBe("text");
    expect(manager.getTypeInfo("priority").inferred.type).toBe("text");
  });

  it("offer their own options, under their own name", () => {
    const app = appWith(results());
    install(app.app, priority, status);
    const { pillEl, open } = renderInto(new FakeElement(), app, null, "status");
    expect(pillEl.text).toBe("Pick Status");
    expect(open().shown).toEqual(["[open]", "[Clear]"]);
  });

  it("can be none at all", () => {
    const { app, typeOf } = appWith(results());
    const uninstall = installDropdownWidget({ app, settings: { properties: [] } });
    expect(typeOf("2 - High")).toBe("text");
    expect(notices).toEqual([]);
    uninstall();
  });
});

describe("Clear", () => {
  it.each([["an option", "2 - High"], ["unmatched text", "urgent"], ["false", false], ["0", 0], ["a list", ["2 - High"]]])(
    "empties %s",
    (_name, value) => {
      const { pillEl, onChange, open } = renderValue(value);
      const menu = open();
      expect(menu.shown.slice(-2)).toEqual(["---", "Clear"]);
      expect(menu.items.at(-1)).toMatchObject({ icon: "lucide-x" });
      menu.pick("Clear");
      expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
      expect(pillEl.dataset.dropdownKind).toBe("empty");
      expect(open().shown).not.toContain("Clear");
    },
  );

  it.each([undefined, null, "", []])("isn't offered on %j", (value) => {
    expect(renderValue(value).open().shown).toEqual(DEFAULT_PRIORITY_OPTIONS.map(({ label }) => `[${label}]`));
  });

  it("stays apart from an option with the same label", () => {
    const { onChange, open } = renderValue("Clear", status);
    const menu = open();
    expect(menu.shown).toEqual(["[open]", "[Clear]", "---", "Clear"]);
    expect(menu.items.map((item) => item !== "separator" && item.checked)).toEqual([false, true, false, undefined]);
    menu.pick("[Clear]");
    expect(onChange).toHaveBeenLastCalledWith("Clear");
    open().pick("Clear");
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe("an open dropdown", () => {
  type Rendered = ReturnType<typeof renderValue>;
  it.each<[string, (rendered: Rendered) => void]>([
    ["Obsidian finishes the edit", ({ pill }) => pill.finishPopoverEdit()],
    ["the value changes", ({ pill }) => pill.setValue("1 - Highest")],
    ["the note scrolls", () => fakeDocument.scroll(true)],
    ["the plugin is turned off", ({ uninstall }) => uninstall()],
  ])("closes when %s, and its items then write nothing", (_name, happen) => {
    const rendered = renderValue("2 - High");
    const menu = rendered.open();
    happen(rendered);
    expect(menu.open).toBe(false);
    expect(fakeDocument.scrollListeners.size).toBe(0);
    menu.pick("[0 - top]");
    menu.pick("Clear");
    expect(rendered.onChange).not.toHaveBeenCalled();
  });

  it("can be opened again after it closed", () => {
    const { pill, onChange, open } = renderValue("2 - High");
    open();
    pill.finishPopoverEdit();
    open().pick("[0 - top]");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("0 - top");
  });

  it("stays open when something that doesn't hold the pill scrolls", () => {
    const { open } = renderValue("2 - High");
    const menu = open();
    fakeDocument.scroll(false);
    expect(menu.open).toBe(true);
  });
});

describe("a Bases cell", () => {
  /** A cell as in Obsidian 1.15.1: it keeps its pill while the widget object and the raw value stay the same. */
  function basesCell(app: FakeApp, key = "priority") {
    const el = new FakeElement();
    const writes: string[] = [];
    let note = "";
    let kept: { widget: object; raw: string } | undefined;
    const render = (next: string, value: unknown) => {
      note = next;
      const { inferred, expected } = app.manager.getTypeInfo(key, value);
      expect(expected).toBe(inferred);
      const raw = JSON.stringify(value);
      if (kept?.widget === inferred && kept.raw === raw) return;
      kept = { widget: inferred, raw };
      el.empty();
      const widget = inferred as unknown as { render(el: FakeElement, value: unknown, context: object): void };
      widget.render(el, value, { key, onChange: (now: unknown) => writes.push(`${note}: ${String(now)}`) });
    };
    return { el, writes, render };
  }
  const click = (pillEl: FakeElement | undefined) => {
    pillEl?.dispatchEvent(new Event("click"));
    return menus.at(-1);
  };

  it("keeps its pill when it's rendered again for the same note, so a mouse press still becomes a click", () => {
    const app = appWith(results());
    const plugin = { app: app.app, settings: { properties: [priority] } };
    installDropdownWidget(plugin);
    const { el, writes, render } = basesCell(app, "Priority");
    render("A", "2 - High");
    const pressed = el.children[0];
    plugin.settings = structuredClone(plugin.settings);
    render("A", "2 - High");
    expect(el.children[0]).toBe(pressed);
    click(pressed)?.pick("[0 - top]");
    expect(writes).toEqual(["A: 0 - top"]);
  });

  it("closes the dropdown when it moves to another note with the same value, and writes only from a new one", () => {
    const app = appWith(results());
    install(app.app, priority, status);
    const { el, writes, render } = basesCell(app);
    render("A", "2 - High");
    const menu = click(el.children[0]);
    app.widgetFor("open", "status");
    expect(menu?.open).toBe(true);

    render("B", "2 - High");
    expect(menu?.open).toBe(false);
    menu?.pick("[0 - top]");
    menu?.pick("Clear");
    expect(writes).toEqual([]);

    click(el.children[0])?.pick("Clear");
    expect(writes).toEqual(["B: null"]);
  });
});

describe("a pill that was replaced", () => {
  it("closes its dropdown when a pill for another property takes its place, and writes nothing", () => {
    const app = appWith(results());
    install(app.app, priority, status);
    const row = new FakeElement();
    const before = renderInto(row, app, "2 - High");
    const menu = before.open();
    row.empty();
    const after = renderInto(row, app, "2 - High", "status");
    expect(menu.open).toBe(false);
    menu.pick("[0 - top]");
    menu.pick("Clear");
    expect(before.onChange).not.toHaveBeenCalled();
    expect(after.onChange).not.toHaveBeenCalled();
  });

  it("writes nothing from a dropdown whose pill left the page, and closes it on the next scroll", () => {
    const { pillEl, onChange, open } = renderValue("2 - High");
    const menu = open();
    pillEl.isConnected = false;
    menu.pick("[0 - top]");
    menu.pick("Clear");
    expect(onChange).not.toHaveBeenCalled();
    fakeDocument.scroll(false);
    expect(menu.open).toBe(false);
  });
});

describe("applySettings", () => {
  /** The plugin, hooked in, with a disk that never finishes writing. */
  function pluginWith(...properties: DropdownProperty[]) {
    const app = appWith(results());
    const plugin = new (DropdownPropertiesPlugin as unknown as new (app: App) => DropdownPropertiesPlugin)(app.app);
    plugin.settings = { properties };
    const saveData = vi.fn(() => new Promise<void>(() => {}));
    plugin.saveData = saveData;
    installDropdownWidget(plugin);
    app.changedKeys();
    return { app, plugin, saveData };
  }

  it.each<[string, DropdownPropertiesSettings, string[]]>([
    ["removes a property", { properties: [priority] }, ["changed status"]],
    ["renames a property", { properties: [priority, { ...status, name: "Stage" }] }, ["changed status", "changed stage"]],
    ["removes every property", { properties: [] }, ["changed priority", "changed status"]],
  ])("%s before the save finishes", (_name, next, changed) => {
    const { app, plugin, saveData } = pluginWith(priority, status);
    const { onChange, open } = renderInto(new FakeElement(), app, "open", "status");
    const menu = open();

    void plugin.applySettings(next);
    expect(menu.open).toBe(false);
    expect(app.changedKeys()).toEqual(changed);
    expect(app.typeOf("open", "status")).toBe("text");
    menu.pick("[Clear]");
    menu.pick("Clear");
    expect(onChange).not.toHaveBeenCalled();
    expect(saveData).toHaveBeenCalledExactlyOnceWith(next);
  });

  it("repaints pills with the new options, and leaves rows alone when only the options changed", () => {
    const { app, plugin } = pluginWith(priority, status);
    const { pillEl, onChange, open } = renderInto(new FakeElement(), app, "open", "status");
    const menu = open();

    void plugin.applySettings({ properties: [priority, { name: "STATUS", options: [{ label: "done", color: "#000000" }] }] });
    expect(app.changedKeys()).toEqual([]);
    expect(pillEl.dataset.dropdownKind).toBe("unknown");
    expect(menu.open).toBe(false);
    menu.pick("[Clear]");
    expect(onChange).not.toHaveBeenCalled();
    expect(open().shown).toEqual(["[done]", "---", "Clear"]);
  });

  it("repaints open pills and closes their menu when a property starts or stops allowing multiple values", () => {
    const { app, plugin } = pluginWith(status);
    const { pillEl, onChange, open } = renderInto(new FakeElement(), app, ["open", "Clear"], "status");
    expect(pillEl.dataset.dropdownKind).toBe("unknown");
    const menu = open();

    void plugin.applySettings({ properties: [{ ...status, multi: true }] });
    expect(app.changedKeys()).toEqual([]);
    expect(menu.open).toBe(false);
    menu.pick("[open]");
    expect(onChange).not.toHaveBeenCalled();
    expect(pillEl.children.map(({ text }) => text)).toEqual(["open", "Clear"]);

    void plugin.applySettings({ properties: [status] });
    expect([...pillEl.classes]).toEqual(["dropdown-pill"]);
    expect([pillEl.text, pillEl.children]).toEqual(["open, Clear", []]);
  });

  it("keeps its own copy of the settings", () => {
    const { plugin } = pluginWith();
    const next = { properties: [structuredClone(status)] };
    void plugin.applySettings(next);
    next.properties.length = 0;
    expect(plugin.settings.properties).toEqual([status]);
  });

  it("tells Obsidian about every configured property, in lowercase, when turned on and off", () => {
    const app = appWith(results());
    const uninstall = install(app.app, priority, status);
    expect(app.changedKeys()).toEqual(["changed priority", "changed status"]);
    uninstall();
    expect(app.changedKeys()).toEqual(["changed priority", "changed status"]);
  });
});

describe("the startup check", () => {
  it("accepts results like 1.15's, and gives the native field back on uninstall", () => {
    const { app, typeOf } = appWith(results());
    const uninstall = install(app);
    expect(typeOf("2 - High")).toBe(WIDGET_TYPE);
    expect(notices).toEqual([]);
    uninstall();
    expect(typeOf("2 - High")).toBe("text");
  });

  it("accepts results like 1.16's, which add finishPopoverEdit", () => {
    const classes = results();
    addMethod(classes.Base, "finishPopoverEdit");
    const { app, typeOf } = appWith(classes);
    install(app);
    expect(typeOf("2 - High")).toBe(WIDGET_TYPE);
    expect(notices).toEqual([]);
  });

  it.each([
    ["their base class", ["Base"]],
    ["each of their classes", ["Text", "Checkbox"]],
  ] as const)("keeps the native field, with one message, when %s has a method the pill lacks", (_where, targets) => {
    const classes = results();
    for (const target of targets) addMethod(classes[target], "nextVersionMethod");
    const { app, typeOf } = appWith(classes);
    const uninstall = install(app);
    expect(typeOf("2 - High")).toBe("text");
    expect(typeOf(true)).toBe("checkbox");
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("nextVersionMethod()");
    uninstall();
    expect(typeOf("2 - High")).toBe("text");
  });

  it("notices a shared method that is set on each result instead of a class", () => {
    const { Text, Checkbox } = results();
    const { app, typeOf } = appWith({
      Text: class extends Text {
        nextVersionMethod = () => {};
      },
      Checkbox: class extends Checkbox {
        nextVersionMethod = () => {};
      },
    });
    install(app);
    expect(typeOf("2 - High")).toBe("text");
    expect(notices).toHaveLength(1);
  });

  it.each([
    ["a new method", "Checkbox", "nextVersionMethod"],
    ["its own version of a method every object has", "Text", "toString"],
  ] as const)("accepts %s that only one result has", (_what, target, name) => {
    const classes = results();
    addMethod(classes[target], name);
    const { app, typeOf } = appWith(classes);
    install(app);
    expect(typeOf("2 - High")).toBe(WIDGET_TYPE);
    expect(notices).toEqual([]);
  });
});
