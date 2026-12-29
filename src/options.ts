/** One choice in a dropdown. `label` is stored verbatim in frontmatter; `color` is `#rrggbb`. */
export interface DropdownOption {
  label: string;
  color: string;
}

/** A frontmatter property shown as a pill. `name` matches keys case-insensitively, like Obsidian does. */
export interface DropdownProperty {
  name: string;
  options: DropdownOption[];
  /** When true, notes store a list of options, shown as side-by-side pills. */
  multi?: boolean;
}

export const DEFAULT_PRIORITY_OPTIONS: readonly DropdownOption[] = [
  { label: "0 - top", color: "#ad1457" },
  { label: "1 - Highest", color: "#d81b60" },
  { label: "2 - High", color: "#ec407a" },
  { label: "3 - Medium", color: "#f06292" },
  { label: "4 - Low", color: "#f48fb1" },
  { label: "5 - Lowest", color: "#f8bbd0" },
];

/** How one value, or one item of a multi-select list, relates to the options. */
export type ItemMatch = { kind: "option"; index: number; option: DropdownOption } | { kind: "unknown"; raw: unknown };

export type OptionMatch = ItemMatch | { kind: "empty" };

/** The label that stands for a frontmatter value: text, true/false and whole numbers have one, anything else doesn't. */
export function labelOf(value: unknown): string | null {
  return typeof value === "string" || typeof value === "boolean" || Number.isSafeInteger(value) ? String(value) : null;
}

/** What picking a label writes: a number for a whole number in its plain form (`2`, not `007`), otherwise the text itself. */
export function valueOf(label: string): string | number {
  const number = Number(label);
  return Number.isSafeInteger(number) && String(number) === label ? number : label;
}

/** True for `[…]`, which stands for a whole list. A single `[[wikilink]]` is ordinary text. */
export function isListLabel(label: string): boolean {
  return label.startsWith("[") && label.endsWith("]") && !/^\[\[[^[\]]+\]\]$/.test(label);
}

const listParts = (label: string): string[] => label.slice(1, -1).split(",").map((part) => part.trim());

/** Why a `[…]` label doesn't describe a flat list, or null if it does or isn't a `[…]` label. */
function presetListProblem(label: string): string | null {
  if (!isListLabel(label)) return null;
  const parts = listParts(label);
  if (parts.join() === "") return "Enter at least one item inside […].";
  if (parts.includes("")) return "Remove empty items inside […].";
  if (parts.some((part) => /[[\]]/.test(part))) return "Nested brackets aren't supported inside […].";
  if (/[\r\n]/.test(label)) return "Remove line breaks inside […].";
  return null;
}

/** The list that a `[eng, 2]` label stands for, or null for any other label. */
export function parsePresetList(label: string): (string | number)[] | null {
  return isListLabel(label) && presetListProblem(label) === null ? listParts(label).map(valueOf) : null;
}

/** The `[eng, 2]` label that stands for a list, or null for any value that such a label can't describe. */
export function formatPresetList(value: unknown): string | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const labels = value.map(labelOf);
  const fits = labels.every((label) => label !== null && label !== "" && label === label.trim() && !/[,[\]\r\n]/.test(label));
  return fits ? `[${labels.join(", ")}]` : null;
}

/** What picking an option writes for a property that holds one: the whole list for a `[…]` label, otherwise one value. */
export function optionValue(label: string): string | number | (string | number)[] {
  return parsePresetList(label) ?? valueOf(label);
}

/** The spelling that single-choice labels are compared in: `[a,b]` and `[a, b]` stand for the same list. */
const singleChoiceKey = (label: string): string => formatPresetList(parsePresetList(label)) ?? label;

/** Obsidian saves an empty list as an empty value, so both count as empty. */
const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

function matchLabel(value: unknown, label: string | null, labels: readonly string[], options: readonly DropdownOption[]): ItemMatch {
  const index = label === null ? -1 : labels.indexOf(label);
  const option = options[index];
  return option ? { kind: "option", index, option } : { kind: "unknown", raw: value };
}

/**
 * Classifies the raw frontmatter value of a property that holds one option. Labels match exactly (no trimming
 * or case folding), so `2 - high` is unknown rather than coerced to `2 - High`. The number 2 matches only the
 * label `2`. A list matches the `[…]` label with the same items in the same order; text that looks like one doesn't.
 */
export function matchOption(value: unknown, options: readonly DropdownOption[]): OptionMatch {
  if (isEmpty(value)) return { kind: "empty" };
  const scalar = labelOf(value);
  const label = scalar !== null && parsePresetList(scalar) ? null : (scalar ?? formatPresetList(value));
  return matchLabel(value, label, options.map((option) => singleChoiceKey(option.label)), options);
}

/** Classifies each item of a multi-select value; none if it's empty. A value that isn't a list counts as its only item. */
export function matchMulti(value: unknown, options: readonly DropdownOption[]): ItemMatch[] {
  const labels = options.map(({ label }) => label);
  return itemsOf(value).map((item) => matchLabel(item, labelOf(item), labels, options));
}

function itemsOf(value: unknown): readonly unknown[] {
  if (isEmpty(value)) return [];
  return Array.isArray(value) ? value : [value];
}

/** A multi-select value with an option taken out, or added at the end. Every other item stays as it is. Null once it's empty. */
export function toggleMultiOption(value: unknown, { label }: DropdownOption): unknown[] | null {
  const items = itemsOf(value);
  const others = items.filter((item) => labelOf(item) !== label);
  if (others.length === items.length) others.push(valueOf(label));
  return others.length === 0 ? null : others;
}

export const LIGHT_TEXT = "#ffffff";
export const DARK_TEXT = "#000000";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** True for a `{ label, color }` entry with a non-empty label and a `#rrggbb` color. */
export function isDropdownOption(value: unknown): value is DropdownOption {
  if (typeof value !== "object" || value === null) return false;
  const { label, color } = value as Partial<Record<keyof DropdownOption, unknown>>;
  return typeof label === "string" && label !== "" && typeof color === "string" && HEX_COLOR.test(color);
}

/** True for a `{ name, options }` entry with a non-empty name whose options all have the right shape; `multi` is optional. */
export function isDropdownProperty(value: unknown): value is DropdownProperty {
  if (typeof value !== "object" || value === null) return false;
  const { name, options, multi } = value as Partial<Record<keyof DropdownProperty, unknown>>;
  if (multi !== undefined && typeof multi !== "boolean") return false;
  return typeof name === "string" && name !== "" && Array.isArray(options) && options.every(isDropdownOption);
}

/**
 * Why the option at `index` can't be saved as part of `options`, or null. Labels are compared like the values in notes are.
 * With `loading`, a single-choice `[…]` label counts as any other text: versions without lists could save ones that
 * aren't valid now. Those versions had no `multi`, so its rule always applies.
 */
export function optionProblem(options: readonly DropdownOption[], index: number, multi = false, loading = false): string | null {
  const option = options[index];
  if (!option) return "There is no such option.";
  if (option.label.trim() === "") return "Enter a label.";
  if (multi && isListLabel(option.label)) return "Add each item as its own option, without the brackets.";
  const listProblem = loading ? null : presetListProblem(option.label);
  if (listProblem !== null) return listProblem;
  const keyOf = loading ? (label: string) => label : singleChoiceKey;
  const key = keyOf(option.label);
  if (options.some((other, i) => i !== index && keyOf(other.label) === key)) return "Another option already has this label.";
  if (!HEX_COLOR.test(option.color)) return "Pick a color.";
  return null;
}

/** The first reason `options` can't be saved, or null if the list is valid. */
export function validateOptions(options: readonly DropdownOption[], multi = false, loading = false): string | null {
  if (options.length === 0) return "Keep at least one option.";
  for (let index = 0; index < options.length; index++) {
    const problem = optionProblem(options, index, multi, loading);
    if (problem !== null) return problem;
  }
  return null;
}

/** Why the name of the property at `index` can't be saved as part of `properties`, or null. */
export function propertyNameProblem(properties: readonly DropdownProperty[], index: number): string | null {
  const property = properties[index];
  if (!property) return "There is no such property.";
  const name = property.name.trim();
  if (name === "") return "Enter a property name.";
  if (name !== property.name) return "Remove the spaces around the name.";
  const taken = (other: DropdownProperty): boolean => other.name.trim().toLowerCase() === name.toLowerCase();
  if (properties.some((other, i) => i !== index && taken(other))) return "Another property already has this name.";
  return null;
}

/**
 * The first reason `properties` can't be saved, or with `loading` can't be used, or null if the list is valid.
 * An empty list is valid: no property gets a pill.
 */
export function validateProperties(properties: readonly DropdownProperty[], loading = false): string | null {
  for (const [index, { options, multi }] of properties.entries()) {
    const problem = propertyNameProblem(properties, index) ?? validateOptions(options, multi, loading);
    if (problem !== null) return problem;
  }
  return null;
}

/** A copy of `items` with the item at `from` moved to `to`; an unchanged copy if either is out of range. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const moved = [...items];
  if (!(from in moved) || !(to in moved)) return moved;
  moved.splice(to, 0, ...moved.splice(from, 1));
  return moved;
}

/** An option to append to `options`: "New option", or "New option 2" and up if taken, in the last option's color. */
export function newOption(options: readonly DropdownOption[]): DropdownOption {
  const taken = new Set(options.map((option) => option.label));
  let label = "New option";
  for (let n = 2; taken.has(label); n++) label = `New option ${n}`;
  return { label, color: options.at(-1)?.color ?? "#f8bbd0" };
}

/** WCAG 2 relative luminance of a `#rrggbb` color. */
export function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Whichever of white or black text has the higher contrast on `bg`. */
export function textColorFor(bg: string): string {
  return contrastRatio(bg, LIGHT_TEXT) >= contrastRatio(bg, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
}

/** Caps how many list nodes and characters an unknown value expands to, since YAML aliases can nest a list exponentially. */
const DESCRIBE_MAX_NODES = 200;
const DESCRIBE_MAX_CHARS = 200;

/** Flattens lists into ", "-joined text. Only a list inside itself shows as "…" (aliases can repeat a list without a cycle). */
export function describeRaw(raw: unknown): string {
  const leaves: string[] = [];
  const path = new Set<unknown[]>();
  let nodes = 0;
  let chars = 0;
  // Returns false once a cap is hit, which stops the whole walk.
  const walk = (value: unknown): boolean => {
    if (++nodes > DESCRIBE_MAX_NODES || chars > DESCRIBE_MAX_CHARS) return false;
    if (!Array.isArray(value)) {
      const text = describeScalar(value);
      leaves.push(text);
      chars += text.length + 2;
      return true;
    }
    if (path.has(value)) {
      leaves.push("…");
      return true;
    }
    path.add(value);
    const complete = value.every(walk);
    path.delete(value);
    return complete;
  };
  const complete = walk(raw);
  const text = leaves.join(", ");
  if (complete && text.length <= DESCRIBE_MAX_CHARS) return text;
  // Drop half an emoji left at the cut.
  return `${text.slice(0, DESCRIBE_MAX_CHARS - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

function describeScalar(raw: unknown): string {
  if (typeof raw === "string") return raw;
  try {
    return JSON.stringify(raw) ?? String(raw);
  } catch {
    try {
      return String(raw);
    } catch {
      return "(unreadable value)";
    }
  }
}
