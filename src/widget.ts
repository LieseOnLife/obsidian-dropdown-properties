import { Menu, Notice, type App, type EventRef } from "obsidian";
import {
  describeRaw,
  matchMulti,
  matchOption,
  optionValue,
  textColorFor,
  toggleMultiOption,
  type DropdownOption,
  type DropdownProperty,
  type ItemMatch,
  type OptionMatch,
} from "./options";
import { findProperty, type DropdownPropertiesSettings } from "./settings";

/**
 * How the pill gets into Obsidian (internal API, checked against 1.15.1 and 1.16.2):
 *
 * `app.metadataTypeManager.getTypeInfo(key, value)` picks the widget that renders a property
 * value. Exactly three callers pass a value: the Properties panel row (create + re-render) and
 * the Bases table cell. We override `getTypeInfo` on this app's instance and return our widget
 * only for those value calls on a configured key. One-argument calls (type menus, Bases column
 * icons and filters, property suggestions) stay native, and the widget is never added to
 * `registeredTypeWidgets`, so it can't appear in a type menu or be saved from one into
 * `assignedWidgets` / `.obsidian/types.json`.
 *
 * Recycled Bases cells: while scrolling, a table moves its cells onto other notes. Obsidian 1.15.1
 * keeps the cell's pill if `getTypeInfo` returns the same widget object and the raw value is equal,
 * without telling the pill, so a menu opened for one note would write to another. A cell always asks
 * `getTypeInfo` when it moves, so every value call closes the open menus of that property first. The
 * widget object must stay the same between calls: pressing the mouse on a cell also makes the table
 * render it again, and a new object would replace the pill mid-press, before its click.
 *
 * Refresh: every rendered pill registers itself in `livePills`, and `refreshWidgets()` re-renders
 * each one in place with the current options. Bases renders cells before attaching them, so "not
 * in the document" doesn't mean "gone": pills are held weakly and leave with their element.
 * Adding or removing a property changes which editor its rows need, so that also takes
 * `notifyPropertyKeysChanged()`, which makes Obsidian render them again.
 */
export const WIDGET_TYPE = "dropdown-property";

interface WidgetContext {
  app: App;
  key: string;
  sourcePath: string;
  onChange(value: unknown): void;
  blur(): void;
}

interface RenderedWidget {
  type?: string;
  containerEl: HTMLElement;
  focus(target?: string): void;
  setValue(value: unknown): void;
  /** Since 1.16. Obsidian calls it on every property when a note closes, so without it a tab can't leave the note. */
  finishPopoverEdit(): void;
}

/** The parts of a note view that lead to the current values of its Properties rows. */
interface NoteView {
  metadataEditor?: { rendered?: { valueEl: HTMLElement; entry: { value: unknown } }[] };
}

/** Methods of a built-in render result that our pill has, or that only the built-in classes call. */
const KNOWN_RESULT_METHODS: Partial<Record<keyof RenderedWidget | "onFocus", true>> = {
  focus: true,
  setValue: true,
  finishPopoverEdit: true,
  onFocus: true,
};

interface PropertyWidget {
  type: string;
  name(): string;
  icon: string;
  validate(value: unknown): boolean;
  render(el: HTMLElement, value: unknown, context: WidgetContext): RenderedWidget;
}

interface TypeInfo {
  expected: PropertyWidget;
  inferred: PropertyWidget;
}

interface MetadataTypeManager {
  registeredTypeWidgets: Record<string, PropertyWidget>;
  getTypeInfo: (this: MetadataTypeManager, key: string, value?: unknown) => TypeInfo;
  trigger(name: string, ...data: unknown[]): void;
}

interface PillHost {
  app: App;
  settings: DropdownPropertiesSettings;
}

/** Returns what a built-in widget renders, or how it differs from the shape our widget copies. Throws if the widget does. */
function checkWidget(app: App, widget: Partial<PropertyWidget> | undefined): Record<string, unknown> | string {
  if (!widget) return "is missing";
  if (typeof widget.type !== "string") return "has no type string";
  if (typeof widget.name !== "function") return "has no name()";
  if (typeof widget.icon !== "string") return "has no icon string";
  if (typeof widget.validate !== "function") return "has no validate()";
  if (typeof widget.render !== "function") return "has no render()";
  // Only a rendered result shows what `render` returns. The element is never attached and the callbacks do nothing.
  const context: WidgetContext = { app, key: "", sourcePath: "", onChange: () => {}, blur: () => {} };
  const rendered = widget.render(createDiv(), null, context) as unknown as Record<string, unknown> | undefined;
  return typeof rendered?.focus === "function" ? rendered : "has a render() result without focus()";
}

/**
 * A method that both built-in results have and our pill doesn't: Obsidian may call it on every
 * property, ours included. A method of only one of them can't be called that way.
 */
function unknownSharedMethod(text: Record<string, unknown>, checkbox: Record<string, unknown>): string | undefined {
  for (let owner: object | null = text; owner && owner !== Object.prototype; owner = Object.getPrototypeOf(owner) as object | null) {
    const found = Object.getOwnPropertyNames(owner).find(
      (name) =>
        !Object.hasOwn(KNOWN_RESULT_METHODS, name) &&
        !(name in Object.prototype) &&
        typeof text[name] === "function" &&
        typeof checkbox[name] === "function",
    );
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Text for anything thrown; `String()` itself throws on a value like `Object.create(null)`. */
function errorText(err: unknown): string {
  try {
    return String(err);
  } catch {
    return "a value with no text form";
  }
}

interface CheckedManager {
  mtm: MetadataTypeManager;
  /** Read at the end of the checks: they call getTypeInfo, and a method may replace itself on its first call. */
  getTypeInfo: MetadataTypeManager["getTypeInfo"];
}

/** Returns the manager if its shape matches what the widget needs, or why it doesn't. */
function findTypeManager(app: App): CheckedManager | string {
  try {
    return checkTypeManager(app);
  } catch (err) {
    return `checking its property widgets threw ${errorText(err)}`;
  }
}

function checkTypeManager(app: App): CheckedManager | string {
  const mtm = (app as App & { metadataTypeManager?: Partial<MetadataTypeManager> })
    .metadataTypeManager;
  if (!mtm) return "app.metadataTypeManager is missing";
  const { getTypeInfo } = mtm;
  if (typeof getTypeInfo !== "function") return "getTypeInfo is not a function";
  if (typeof mtm.trigger !== "function") return "trigger is not a function";
  // The probes use an empty key: a real one could have any type assigned in this vault.
  // Labels render through the text widget, true/false values through the checkbox.
  const text = checkWidget(app, mtm.registeredTypeWidgets?.text);
  if (typeof text === "string") return `the built-in text widget ${text}`;
  const checkbox = checkWidget(app, mtm.registeredTypeWidgets?.checkbox);
  if (typeof checkbox === "string") return `the built-in checkbox widget ${checkbox}`;
  const unknownMethod = unknownSharedMethod(text, checkbox);
  if (unknownMethod !== undefined) return `the built-in widgets have a new method, ${unknownMethod}()`;
  for (const value of ["probe", true]) {
    const info: Partial<TypeInfo> | undefined = getTypeInfo.call(mtm as MetadataTypeManager, "", value);
    for (const kind of ["expected", "inferred"] as const) {
      const checked = checkWidget(app, info?.[kind]);
      if (typeof checked === "string") return `getTypeInfo's ${kind} widget for a ${typeof value} ${checked}`;
    }
  }
  const { getTypeInfo: current } = mtm;
  if (typeof current !== "function") return "getTypeInfo is not a function after a call";
  return { mtm: mtm as MetadataTypeManager, getTypeInfo: current };
}

function showMismatch(reason: string): void {
  console.warn(`Dropdown Properties: disabled, ${reason}`);
  new Notice(
    `Dropdown Properties can't hook into this version of Obsidian (${reason}). ` +
      "Your properties keep their normal editors.",
  );
}

/**
 * Renders the pill for `match` into `el` (replacing its contents). The tooltip repeats the value,
 * since a narrow Bases cell cuts it off with an ellipsis.
 */
export function renderPill(
  el: HTMLElement,
  match: OptionMatch,
  propertyName: string,
  options: readonly DropdownOption[],
): void {
  el.empty();
  el.removeClass("dropdown-pill-list");
  el.addClass("dropdown-pill");
  el.dataset.dropdownKind = match.kind;
  el.style.removeProperty("--dropdown-bg");
  el.style.removeProperty("--dropdown-fg");
  switch (match.kind) {
    case "option":
      el.style.setProperty("--dropdown-bg", match.option.color);
      el.style.setProperty("--dropdown-fg", textColorFor(match.option.color));
      el.setText(match.option.label);
      el.title = `${propertyName}: ${match.option.label}. Click to change.`;
      break;
    case "unknown": {
      // Only an item of a list can be blank text; without quotes its pill would collapse.
      const raw = describeRaw(match.raw);
      const text = raw.trim() ? raw : JSON.stringify(raw);
      el.setText(text);
      el.title = `"${text}" doesn't match any of the ${options.length} options for ${propertyName}. Click to pick one.`;
      break;
    }
    case "empty":
      el.setText(`Pick ${propertyName}`);
      el.title = `No ${propertyName} set. Click to pick an option.`;
      break;
  }
}

/** Whether two frontmatter values are the same. Nested lists and objects that were read separately count as different. */
function sameValue(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return Object.is(a, b);
  return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
}

/** Renders one pill per item into `el`, replacing its contents. `el` itself stays the button that opens the menu. */
function renderPillList(el: HTMLElement, matches: readonly ItemMatch[], { name, options }: DropdownProperty): void {
  el.empty();
  el.removeClass("dropdown-pill");
  el.addClass("dropdown-pill-list");
  delete el.dataset.dropdownKind;
  el.style.removeProperty("--dropdown-bg");
  el.style.removeProperty("--dropdown-fg");
  const items = matches.map((match) => (match.kind === "option" ? match.option.label : describeRaw(match.raw)));
  el.title = `${name}: ${items.join(", ")}. Click to change.`;
  for (const match of matches) {
    const itemEl = el.createSpan();
    renderPill(itemEl, match, name, options);
    // The list's own tooltip names every item, also those that a Bases cell cuts off.
    itemEl.removeAttribute("title");
  }
}

class DropdownPill implements RenderedWidget {
  readonly type = WIDGET_TYPE;
  readonly pillEl: HTMLElement;
  private menu: Menu | null = null;
  /** Bumped whenever an open menu stops being valid; a pick only counts with the token it opened with. */
  private menuToken = 0;
  /** Scrolling moves the pill from under its menu, and can move a Bases cell onto another note. */
  private readonly closeOnScroll = (evt: Event): void => {
    // A long menu scrolls too; only a scroll of something around the pill counts, or any once the pill is gone.
    if (!this.connected || (evt.target as Node).contains(this.pillEl)) this.closeMenu();
  };

  constructor(
    readonly containerEl: HTMLElement,
    private value: unknown,
    private readonly host: PillHost,
    private readonly context: WidgetContext,
    /** False once the widget is uninstalled; from then on the pill ignores clicks and keys, and never writes. */
    private readonly installed: () => boolean,
  ) {
    this.pillEl = containerEl.createSpan({ attr: { tabindex: "0", role: "button" } });
    this.pillEl.addEventListener("click", (evt) => {
      if (!this.installed()) return;
      evt.preventDefault();
      evt.stopPropagation();
      this.openMenu();
    });
    this.pillEl.addEventListener("keydown", (evt) => {
      if (evt.isComposing || !this.installed()) return;
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        evt.stopPropagation();
        this.openMenu();
      } else if (evt.key === "Escape") {
        evt.preventDefault();
        evt.stopPropagation();
        context.blur();
      }
    });
    this.refresh();
  }

  get connected(): boolean {
    return this.pillEl.isConnected;
  }

  /** Whether this pill edits the property with this lowercase name. */
  edits(lowerKey: string): boolean {
    return this.context.key.toLowerCase() === lowerKey;
  }

  /** The property this pill edits, or undefined once it's no longer configured. */
  private get property(): DropdownProperty | undefined {
    return findProperty(this.host.settings.properties, this.context.key);
  }

  refresh(): void {
    const { property } = this;
    // Obsidian replaces the pill with its own editor once it hears that the property is gone.
    if (!property) return this.closeMenu();
    const { name, options, multi } = property;
    const items = multi ? matchMulti(this.value, options) : [];
    if (items.length > 0) renderPillList(this.pillEl, items, property);
    else renderPill(this.pillEl, multi ? { kind: "empty" } : matchOption(this.value, options), name, options);
  }

  focus(): void {
    this.pillEl.focus();
  }

  setValue(value: unknown): void {
    this.closeMenu();
    this.value = value;
    this.refresh();
  }

  finishPopoverEdit(): void {
    this.closeMenu();
  }

  closeMenu(): void {
    openedPills.delete(this);
    this.menuToken++;
    const menu = this.menu;
    this.menu = null;
    menu?.hide();
  }

  /**
   * Obsidian doesn't redraw a Properties row that has focus when sync, another pane or another note in the
   * same tab changes its value, but the row knows the new one. Without it, a toggle would undo that change.
   * A Bases table redraws its cells even with focus, so a pill there always has the current value.
   */
  private readRow(): void {
    this.host.app.workspace.iterateAllLeaves(({ view }) => {
      const row = (view as NoteView).metadataEditor?.rendered?.find(({ valueEl }) => valueEl === this.containerEl);
      if (row && !sameValue(row.entry.value, this.value)) this.setValue(row.entry.value);
    });
  }

  private openMenu(): void {
    this.closeMenu();
    this.readRow();
    const { property } = this;
    if (!property) return;
    openedPills.add(this);
    const token = this.menuToken;
    const { name, options, multi } = property;
    const current: OptionMatch[] = multi ? matchMulti(this.value, options) : [matchOption(this.value, options)];
    const selected = new Set(current.map((match) => (match.kind === "option" ? match.index : -1)));
    // Native menus would drop the colored pill titles to plain text.
    const menu = new Menu().setUseNativeMenu(false);
    this.menu = menu;
    const { doc } = this.pillEl;
    menu.onHide(() => {
      doc.removeEventListener("scroll", this.closeOnScroll, { capture: true });
      if (this.menu === menu) this.menu = null;
    });
    // The Properties panel's onChange writes to whichever file the leaf shows now, so a menu left
    // open across a file switch, a new value or a settings change must not write.
    const write = (value: unknown, allowed: (property: DropdownProperty) => boolean): void => {
      this.readRow();
      if (token !== this.menuToken || !this.installed() || !this.connected) return;
      const { property } = this;
      if (!property || !allowed(property)) return;
      this.setValue(value);
      this.context.onChange(value);
    };
    options.forEach((option, index) => {
      const { label } = option;
      menu.addItem((item) => {
        const title = createFragment((frag) => {
          renderPill(frag.createSpan(), { kind: "option", index, option }, name, options);
        });
        item
          .setTitle(title)
          .setChecked(selected.has(index))
          .onClick(() => {
            const value = multi ? toggleMultiOption(this.value, option) : optionValue(label);
            write(value, (now) => now.multi === multi && now.options.some((o) => o.label === label));
          });
      });
    });
    if (current.some(({ kind }) => kind !== "empty")) {
      menu.addSeparator();
      // Plain text, so it can't be mistaken for an option labelled "Clear".
      menu.addItem((item) => {
        item
          .setIcon("lucide-x")
          .setTitle("Clear")
          .onClick(() => write(null, () => true));
      });
    }
    const rect = this.pillEl.getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom }, doc);
    doc.addEventListener("scroll", this.closeOnScroll, { capture: true, passive: true });
  }
}

/** A pill lives as long as its element, whose listeners hold it. */
const livePills = new Set<WeakRef<DropdownPill>>();
const collected = new FinalizationRegistry<WeakRef<DropdownPill>>((ref) => livePills.delete(ref));

/** Pills whose last menu could still write: from opening it until `closeMenu()`, even if it was dismissed before that. */
const openedPills = new Set<DropdownPill>();

function track(pill: DropdownPill): void {
  // Obsidian doesn't tell a pill it replaces, whose open menu would stay up and do nothing.
  for (const opened of openedPills) if (!opened.connected) opened.closeMenu();
  const ref = new WeakRef(pill);
  livePills.add(ref);
  collected.register(pill, ref);
}

function closeAllMenus(): void {
  for (const pill of openedPills) pill.closeMenu();
}

function forgetAll(): void {
  closeAllMenus();
  livePills.clear();
}

/** Closes open pill menus and re-renders every open pill with the current options; see the module comment. */
export function refreshWidgets(): void {
  for (const ref of livePills) {
    const pill = ref.deref();
    pill?.closeMenu();
    pill?.refresh();
  }
}

/** Obsidian compares this event's key with the lowercase key of each open row, so any other case is ignored. */
function triggerChanged(mtm: MetadataTypeManager, key: string): void {
  mtm.trigger("changed", key.toLowerCase());
}

/** Makes Obsidian render the open rows and Bases cells of these properties again, in whichever editor they now need. */
export function notifyPropertyKeysChanged(app: App, keys: Iterable<string>): void {
  const mtm = (app as App & { metadataTypeManager?: MetadataTypeManager }).metadataTypeManager;
  if (typeof mtm?.trigger !== "function") return;
  for (const key of keys) {
    try {
      triggerChanged(mtm, key);
    } catch {
      // A listener failed: rows it covers keep their old editor until Obsidian redraws them.
    }
  }
}

/**
 * Makes the values of configured properties render as pills in this app. Returns the uninstaller. If the internal
 * API doesn't match, leaves native Properties alone, shows one Notice and returns a no-op.
 */
export function installDropdownWidget(host: PillHost): () => void {
  const found = findTypeManager(host.app);
  if (typeof found === "string") {
    showMismatch(found);
    return () => {};
  }
  const { mtm, getTypeInfo: previous } = found;
  let active = true;

  /** One widget per lowercase property name, kept through settings changes; see the module comment. */
  const widgets = new Map<string, PropertyWidget>();
  const widgetFor = (lowerKey: string): PropertyWidget => {
    let widget = widgets.get(lowerKey);
    if (!widget) {
      widget = {
        type: WIDGET_TYPE,
        name: () => findProperty(host.settings.properties, lowerKey)?.name ?? lowerKey,
        icon: "lucide-flag",
        validate: () => true,
        render: (el, value, context) => {
          const pill = new DropdownPill(el, value, host, context, () => active);
          track(pill);
          return pill;
        },
      };
      widgets.set(lowerKey, widget);
    }
    return widget;
  };

  let ownBefore: PropertyDescriptor | undefined;
  let fileOpenRef: EventRef | undefined;
  const override = function (this: MetadataTypeManager, ...args: [string, unknown?]): TypeInfo {
    const key: unknown = args[0];
    if (active && args.length >= 2 && typeof key === "string") {
      if (findProperty(host.settings.properties, key)) {
        const lowerKey = key.toLowerCase();
        // The caller may be a Bases cell moving to another note; see the module comment.
        for (const pill of openedPills) if (pill.edits(lowerKey)) pill.closeMenu();
        const widget = widgetFor(lowerKey);
        return { expected: widget, inferred: widget };
      }
    }
    return previous.apply(this, args);
  };
  const uninstall = (): void => {
    // This alone kills every pill and makes the override a pass-through; the rest is cleanup.
    active = false;
    // Unwrap only if nobody wrapped us since.
    if (Object.getOwnPropertyDescriptor(mtm, "getTypeInfo")?.value === override) {
      try {
        if (ownBefore) Object.defineProperty(mtm, "getTypeInfo", ownBefore);
        else delete (mtm as Partial<MetadataTypeManager>).getTypeInfo;
      } catch {
        // Someone locked the property since; the inactive override stays.
      }
    }
    if (fileOpenRef) host.app.workspace.offref(fileOpenRef);
    forgetAll();
    notifyPropertyKeysChanged(host.app, host.settings.properties.map(({ name }) => name));
  };
  try {
    // Descriptors, not reads and assignments: a getter can throw and a setter can ignore the value.
    ownBefore = Object.getOwnPropertyDescriptor(mtm, "getTypeInfo");
    // A menu opened on the old note must not stay up after switching notes.
    fileOpenRef = host.app.workspace.on("file-open", closeAllMenus);
    // Keeps an existing property's flags: a non-configurable one can still take a new value, but not new flags.
    const { configurable = true, enumerable = true, writable = true } = ownBefore ?? {};
    Object.defineProperty(mtm, "getTypeInfo", { value: override, writable, configurable, enumerable });
    for (const { name } of host.settings.properties) triggerChanged(mtm, name);
  } catch (err) {
    try {
      uninstall();
    } catch {
      // The pills and the override are already inactive; what's left must not cost the Notice.
    }
    showMismatch(`setup failed: ${errorText(err)}`);
    return () => {};
  }

  return () => {
    if (active) uninstall();
  };
}
