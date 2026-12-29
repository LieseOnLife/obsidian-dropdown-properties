import { describe, expect, it } from "vitest";
import { contrastRatio, DEFAULT_PRIORITY_OPTIONS, textColorFor, validateProperties, type DropdownProperty } from "../src/options";
import { applySequence, matchingSequenceId, newProperty, PINK_SEQUENCES, sequenceColors } from "../src/palettes";

const optionsIn = (colors: string[]) => colors.map((color, i) => ({ label: `Option ${i + 1}`, color }));
const named = (...names: string[]): DropdownProperty[] => names.map((name) => ({ name, options: optionsIn(["#123456"]) }));

describe("sequenceColors", () => {
  it.each(PINK_SEQUENCES)("gives $name's own stops for six options", ({ stops }) => {
    expect(sequenceColors(stops, 6)).toEqual(stops);
  });

  it("spreads fewer or more options evenly from the first stop to the last", () => {
    const stops = ["#000000", "#0a0a0a", "#ffffff"] as const;
    expect(sequenceColors(stops, 0)).toEqual([]);
    expect(sequenceColors(stops, 1)).toEqual(["#000000"]);
    expect(sequenceColors(stops, 2)).toEqual(["#000000", "#ffffff"]);
    expect(sequenceColors(stops, 3)).toEqual([...stops]);
    expect(sequenceColors(stops, 5)).toEqual(["#000000", "#050505", "#0a0a0a", "#858585", "#ffffff"]);
  });

  it.each([1, 2, 3, 6, 10, 20])("gives %i different, readable colors in every sequence", (count) => {
    for (const { stops } of PINK_SEQUENCES) {
      const colors = sequenceColors(stops, count);
      expect(new Set(colors).size).toBe(count);
      for (const color of colors) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/);
        expect(contrastRatio(color, textColorFor(color))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("applySequence and matchingSequenceId", () => {
  it.each([1, 2, 3, 6, 10])("recolors %i options so that the sequence is recognized", (count) => {
    const before = optionsIn(Array<string>(count).fill("#123456"));
    for (const { id } of PINK_SEQUENCES) {
      const after = applySequence(before, id);
      expect(after.map(({ label }) => label)).toEqual(before.map(({ label }) => label));
      expect(matchingSequenceId(after)).toBe(id);
    }
    expect(before.every(({ color }) => color === "#123456")).toBe(true);
  });

  it("recognizes the default priority options as Classic Pink, in any letter case", () => {
    expect(matchingSequenceId(DEFAULT_PRIORITY_OPTIONS)).toBe("classic-pink");
    expect(matchingSequenceId(DEFAULT_PRIORITY_OPTIONS.map((o) => ({ ...o, color: o.color.toUpperCase() })))).toBe("classic-pink");
  });

  it("recognizes no sequence in other colors, another order or an empty list", () => {
    expect(matchingSequenceId(DEFAULT_PRIORITY_OPTIONS.map((o, i) => (i === 2 ? { ...o, color: "#00ff00" } : o)))).toBeNull();
    expect(matchingSequenceId([...DEFAULT_PRIORITY_OPTIONS].reverse())).toBeNull();
    expect(matchingSequenceId([])).toBeNull();
  });

  it("falls back to Classic Pink for an unknown id", () => {
    expect(matchingSequenceId(applySequence(optionsIn(["#123456", "#123456"]), "gone"))).toBe("classic-pink");
  });
});

const noLabels = () => [];

describe("newProperty", () => {
  it("takes the next free name and the next sequence, and stays valid", () => {
    const properties = named("priority");
    for (let i = 0; i < 6; i++) properties.push(newProperty(properties, noLabels));
    expect(properties.map(({ name }) => name)).toEqual(["priority", "status", "stage", "category", "area", "property 2", "property 3"]);
    expect(properties.slice(1).map(({ options }) => matchingSequenceId(options))).toEqual([
      "hot-magenta",
      "dusty-rose",
      "coral-blossom",
      "classic-pink",
      "hot-magenta",
      "dusty-rose",
    ]);
    expect(newProperty([], noLabels).options.map(({ label }) => label)).toEqual(["Option 1", "Option 2", "Option 3"]);
    expect(validateProperties(properties)).toBeNull();
  });

  it("skips names taken in another letter case or with spaces around them", () => {
    expect(newProperty(named("STATUS", " Stage "), noLabels).name).toBe("category");
  });

  it("takes the values its name already has as options, shaded from the first stop to the last", () => {
    const values: Record<string, string[]> = { status: ["blocked", "done", "open"] };
    expect(newProperty(named("priority"), (name) => values[name] ?? [])).toEqual({
      name: "status",
      options: [
        { label: "blocked", color: "#880e4f" },
        { label: "done", color: "#fa206c" },
        { label: "open", color: "#ffbad2" },
      ],
    });
  });

  it.each([
    [["open"], ["open", "Option 2", "Option 3"]],
    [["done", "open"], ["done", "open", "Option 3"]],
    [["a", "b", "c", "d"], ["a", "b", "c", "d"]],
    [["Option 2"], ["Option 2", "Option 3", "Option 4"]],
    [["Option 3"], ["Option 3", "Option 2", "Option 4"]],
    [["Option 3", "x"], ["Option 3", "x", "Option 4"]],
  ])("tops up %j to three options without repeating a label", (values, labels) => {
    const property = newProperty([], () => values);
    expect(property.options.map(({ label }) => label)).toEqual(labels);
    expect(matchingSequenceId(property.options)).toBe("classic-pink");
    expect(validateProperties([property])).toBeNull();
  });
});
