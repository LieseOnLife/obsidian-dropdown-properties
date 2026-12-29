/** One choice in a dropdown. `label` is stored verbatim in frontmatter; `color` is `#rrggbb`. */
export interface DropdownOption {
  label: string;
  color: string;
}

/** A frontmatter property shown as a pill. `name` matches keys case-insensitively, like Obsidian does. */
export interface DropdownProperty {
  name: string;
  options: DropdownOption[];
}

export const DEFAULT_PRIORITY_OPTIONS: readonly DropdownOption[] = [
  { label: "0 - top", color: "#ad1457" },
  { label: "1 - Highest", color: "#d81b60" },
  { label: "2 - High", color: "#ec407a" },
  { label: "3 - Medium", color: "#f06292" },
  { label: "4 - Low", color: "#f48fb1" },
  { label: "5 - Lowest", color: "#f8bbd0" },
];

export type OptionMatch =
  | { kind: "option"; index: number; option: DropdownOption }
  | { kind: "empty" }
  | { kind: "unknown"; raw: unknown };

/** The label that stands for a frontmatter value: text, true/false and whole numbers have one, anything else doesn't. */
export function labelOf(value: unknown): string | null {
  return typeof value === "string" || typeof value === "boolean" || Number.isSafeInteger(value) ? String(value) : null;
}

/** What picking a label writes: a number for a whole number in its plain form (`2`, not `007`), otherwise the text itself. */
export function valueOf(label: string): string | number {
  const number = Number(label);
  return Number.isSafeInteger(number) && String(number) === label ? number : label;
}

/**
 * Classifies a raw frontmatter value. Labels match exactly (no trimming or case folding),
 * so `2 - high` is unknown rather than coerced to `2 - High`. The number 2 matches only the label `2`.
 */
export function matchOption(value: unknown, options: readonly DropdownOption[]): OptionMatch {
  if (value === undefined || value === null || value === "") return { kind: "empty" };
  const label = labelOf(value);
  const index = options.findIndex((option) => option.label === label);
  const option = options[index];
  return option ? { kind: "option", index, option } : { kind: "unknown", raw: value };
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

/** True for a `{ name, options }` entry with a non-empty name whose options all have the right shape. */
export function isDropdownProperty(value: unknown): value is DropdownProperty {
  if (typeof value !== "object" || value === null) return false;
  const { name, options } = value as Partial<Record<keyof DropdownProperty, unknown>>;
  return typeof name === "string" && name !== "" && Array.isArray(options) && options.every(isDropdownOption);
}

/** Why the option at `index` can't be saved as part of `options`, or null. Labels are compared exactly, like `matchOption` does. */
export function optionProblem(options: readonly DropdownOption[], index: number): string | null {
  const option = options[index];
  if (!option) return "There is no such option.";
  if (option.label.trim() === "") return "Enter a label.";
  if (options.some((other, i) => i !== index && other.label === option.label)) return "Another option already has this label.";
  if (!HEX_COLOR.test(option.color)) return "Pick a color.";
  return null;
}

/** The first reason `options` can't be saved, or null if the list is valid. */
export function validateOptions(options: readonly DropdownOption[]): string | null {
  if (options.length === 0) return "Keep at least one option.";
  for (let index = 0; index < options.length; index++) {
    const problem = optionProblem(options, index);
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

/** The first reason `properties` can't be saved, or null if the list is valid. An empty list is valid: no property gets a pill. */
export function validateProperties(properties: readonly DropdownProperty[]): string | null {
  for (const [index, { options }] of properties.entries()) {
    const problem = propertyNameProblem(properties, index) ?? validateOptions(options);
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
