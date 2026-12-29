import type { DropdownOption, DropdownProperty } from "./options";

/** Shades for a property's options, from strongest to softest. Stops are lowercase `#rrggbb`. */
export interface PinkSequence {
  id: string;
  name: string;
  stops: readonly [string, ...string[]];
}

const CLASSIC_PINK: PinkSequence = {
  id: "classic-pink",
  name: "Classic Pink",
  stops: ["#ad1457", "#d81b60", "#ec407a", "#f06292", "#f48fb1", "#f8bbd0"],
};

export const PINK_SEQUENCES: readonly PinkSequence[] = [
  CLASSIC_PINK,
  { id: "hot-magenta", name: "Hot Magenta", stops: ["#880e4f", "#c51162", "#f50057", "#ff4081", "#ff80ab", "#ffbad2"] },
  { id: "dusty-rose", name: "Dusty Rose", stops: ["#6e2c46", "#944663", "#b4637a", "#d78298", "#ea9ab2", "#f5ccd8"] },
  { id: "coral-blossom", name: "Coral Blossom", stops: ["#9c1f4b", "#c93764", "#e85678", "#f27d92", "#f7a6b2", "#fcd1d7"] },
];

/** `count` colors spread evenly over `stops`, first and last included. As many colors as stops gives the stops themselves. */
export function sequenceColors(stops: readonly [string, ...string[]], count: number): string[] {
  if (count <= 0) return [];
  if (count === 1) return [stops[0].toLowerCase()];
  return Array.from({ length: count }, (_, i) => {
    // Multiplying first keeps a color that lands on a stop exact.
    const at = (i * (stops.length - 1)) / (count - 1);
    const from = stops[Math.floor(at)] ?? stops[0];
    const to = stops[Math.ceil(at)] ?? from;
    const channel = (offset: number): string => {
      const [a, b] = [from, to].map((stop) => parseInt(stop.slice(offset, offset + 2), 16)) as [number, number];
      return Math.round(a + (b - a) * (at % 1)).toString(16).padStart(2, "0");
    };
    return `#${channel(1)}${channel(3)}${channel(5)}`;
  });
}

/** A copy of `options` in the colors of a sequence; an unknown id means Classic Pink. */
export function applySequence(options: readonly DropdownOption[], sequenceId: string): DropdownOption[] {
  const { stops } = PINK_SEQUENCES.find(({ id }) => id === sequenceId) ?? CLASSIC_PINK;
  const colors = sequenceColors(stops, options.length);
  return options.map((option, i) => ({ ...option, color: colors[i] ?? option.color }));
}

/** The sequence that `options` are colored with, or null for any other colors. */
export function matchingSequenceId(options: readonly DropdownOption[]): string | null {
  if (options.length === 0) return null;
  const match = PINK_SEQUENCES.find(({ stops }) =>
    sequenceColors(stops, options.length).every((color, i) => options[i]?.color.toLowerCase() === color),
  );
  return match?.id ?? null;
}

const SUGGESTED_NAMES = ["status", "stage", "category", "area"];

/** Options in a sequence for the values a property already has, topped up with "Option n" to at least three. */
export function starterOptions(labels: readonly string[], sequenceId: string): DropdownOption[] {
  const shown = [...labels];
  for (let n = shown.length + 1; shown.length < 3; n++) if (!shown.includes(`Option ${n}`)) shown.push(`Option ${n}`);
  return applySequence(shown.map((label) => ({ label, color: "" })), sequenceId);
}

/** A property to append to `existing`: an unused name, with starter options in the next sequence. */
export function newProperty(existing: readonly DropdownProperty[], labelsFor: (name: string) => readonly string[]): DropdownProperty {
  const taken = new Set(existing.map(({ name }) => name.trim().toLowerCase()));
  let name = SUGGESTED_NAMES.find((suggestion) => !taken.has(suggestion));
  for (let n = 2; name === undefined; n++) if (!taken.has(`property ${n}`)) name = `property ${n}`;
  const { id } = PINK_SEQUENCES[existing.length % PINK_SEQUENCES.length] ?? CLASSIC_PINK;
  return { name, options: starterOptions(labelsFor(name), id) };
}
