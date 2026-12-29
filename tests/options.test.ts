import { describe, expect, it, vi } from "vitest";
import {
  DARK_TEXT,
  DEFAULT_PRIORITY_OPTIONS,
  LIGHT_TEXT,
  contrastRatio,
  describeRaw,
  formatPresetList,
  matchMulti,
  matchOption,
  moveItem,
  newOption,
  optionProblem,
  optionValue,
  parsePresetList,
  propertyNameProblem,
  textColorFor,
  toggleMultiOption,
  validateOptions,
  validateProperties,
  type DropdownOption,
} from "../src/options";
import { DEFAULT_SETTINGS, findProperty, settingsFromData } from "../src/settings";

const now = { label: "Now", color: "#123456" };

describe("describeRaw", () => {
  it("shows a list repeated by a YAML alias in full", () => {
    const shared = ["2 - High", "3 - Medium"];
    expect(describeRaw([shared, shared])).toBe("2 - High, 3 - Medium, 2 - High, 3 - Medium");
  });

  it("shows a list inside itself as …", () => {
    const loop: unknown[] = ["a"];
    loop.push(loop);
    expect(describeRaw(loop)).toBe("a, …");
  });

  it("caps a list that aliases nest exponentially", () => {
    let list: unknown[] = ["x", "x"];
    for (let i = 0; i < 40; i++) list = [list, list];
    const text = describeRaw(list);
    expect(text.endsWith("…")).toBe(true);
    expect(text.length).toBeLessThan(300);
  });

  it("caps one long string at 200 characters, … included", () => {
    expect(describeRaw("x".repeat(200))).toBe("x".repeat(200));
    expect(describeRaw("x".repeat(5000))).toBe(`${"x".repeat(199)}…`);
    expect(describeRaw(["a", "x".repeat(5000)])).toBe(`a, ${"x".repeat(196)}…`);
  });

  it("doesn't cut an emoji in half", () => {
    expect(describeRaw(`${"x".repeat(198)}🌸${"x".repeat(50)}`)).toBe(`${"x".repeat(198)}…`);
  });

  it("caps exponential nesting of empty lists", () => {
    let list: unknown[] = [];
    for (let i = 0; i < 40; i++) list = [list, list];
    expect(describeRaw(list)).toBe("…");
  });

  it("falls back when a value can't be turned into text", () => {
    const hostile = { toJSON: () => { throw new Error("no"); }, toString: () => { throw new Error("no"); } };
    expect(describeRaw(hostile)).toBe("(unreadable value)");
  });
});

describe("matchOption", () => {
  it.each(DEFAULT_PRIORITY_OPTIONS.map((option, index) => [option.label, index] as const))(
    "matches %j as option %i",
    (label, index) => {
      expect(matchOption(label, DEFAULT_PRIORITY_OPTIONS)).toEqual({
        kind: "option",
        index,
        option: DEFAULT_PRIORITY_OPTIONS[index],
      });
    },
  );

  it.each([undefined, null, ""])("treats %j as empty", (value) => {
    expect(matchOption(value, DEFAULT_PRIORITY_OPTIONS)).toEqual({ kind: "empty" });
  });

  it.each([
    ["the number 2", 2],
    ["the bare string \"2\"", "2"],
    ["a case mismatch", "2 - high"],
    ["a leading space", " 2 - High"],
    ["a trailing space", "2 - High "],
    ["a list", ["2 - High"]],
    ["the string \"true\"", "true"],
    ["the boolean true", true],
    ["the boolean false", false],
  ])("treats %s as unknown and keeps the raw value", (_name, raw) => {
    expect(matchOption(raw, DEFAULT_PRIORITY_OPTIONS)).toEqual({ kind: "unknown", raw });
  });

  it.each([[true, "true"], [false, "false"], [2, "2"], [0, "0"], [-1, "-1"]])("matches the value %j to the label %j", (value, label) => {
    const options = [{ label: `${label} `, color: "#000000" }, { label, color: "#000000" }];
    expect(matchOption(value, options)).toMatchObject({ kind: "option", index: 1 });
    expect(matchOption(label, options)).toMatchObject({ kind: "option", index: 1 });
  });

  it.each<[unknown, string]>([[2.5, "2.5"], [NaN, "NaN"], [Infinity, "Infinity"], [2 ** 53, String(2 ** 53)], [["open"], "open"], [2, "2.0"]])(
    "doesn't match the value %j to the label %j",
    (value, label) => {
      expect(matchOption(value, [{ label, color: "#000000" }])).toEqual({ kind: "unknown", raw: value });
    },
  );

  it("matches against the options it's given, not the defaults", () => {
    const options = [{ label: "urgent", color: "#000000" }];
    expect(matchOption("urgent", options)).toMatchObject({ kind: "option", index: 0 });
    expect(matchOption("0 - top", options)).toEqual({ kind: "unknown", raw: "0 - top" });
  });
});

const optionsFor = (...labels: string[]): DropdownOption[] => labels.map((label) => ({ label, color: "#123456" }));

describe("a [list] option", () => {
  it.each<[string, (string | number)[]]>([
    ["[eng, product]", ["eng", "product"]],
    ["[ eng,product ]", ["eng", "product"]],
    ["[1, 02, true]", [1, "02", "true"]],
    ["[solo]", ["solo"]],
  ])("%j writes the list %j, and matches it in a note", (label, list) => {
    expect(optionValue(label)).toEqual(list);
    expect(matchOption(list, optionsFor("eng", label))).toMatchObject({ kind: "option", index: 1 });
  });

  it.each(["[WIP] task", "eng, product", "[[Wiki link]]", "[", "[]", "[ ]", "[a,,b]", "[a, [b]]", "[[a], [b]]", "[a\nb]"])(
    "%j is no list, so it writes itself",
    (label) => {
      expect(parsePresetList(label)).toBeNull();
      expect(optionValue(label)).toBe(label);
    },
  );

  it.each<[unknown]>([[["product", "eng"]], [["eng"]], [["eng", "product", "x"]], [["Eng", "product"]], [["eng", ["product"]]], ["[eng, product]"]])(
    "[eng, product] doesn't match %j",
    (value) => {
      expect(matchOption(value, optionsFor("[eng, product]", "eng"))).toEqual({ kind: "unknown", raw: value });
    },
  );

  it("matches items like single values: by their label, whatever their type", () => {
    expect(matchOption(["2", true], optionsFor("[2, true]")).kind).toBe("option");
    expect(matchOption([2, "true"], optionsFor("[2, true]")).kind).toBe("option");
  });

  it("leaves an option labelled as a link matching that text", () => {
    expect(matchOption("[[Project]]", optionsFor("[[Project]]")).kind).toBe("option");
    expect(validateOptions(optionsFor("[[Project]]"))).toBeNull();
    expect(validateOptions(optionsFor("[[Project]]"), true)).toBeNull();
  });

  it.each<[unknown, string | null]>([
    [["eng", 2, true], "[eng, 2, true]"],
    [[], null],
    ["eng", null],
    [["a, b"], null],
    [["a]"], null],
    [["a", ""], null],
    [["a", " b"], null],
    [["a\nb"], null],
    [["a", null], null],
    [["a", 2.5], null],
  ])("for the list %j is %j", (list, label) => {
    expect(formatPresetList(list)).toBe(label);
  });

  it.each([
    ["[]", "Enter at least one item inside […]."],
    ["[  ]", "Enter at least one item inside […]."],
    ["[,]", "Remove empty items inside […]."],
    ["[a, , b]", "Remove empty items inside […]."],
    ["[a, [b]]", "Nested brackets aren't supported inside […]."],
    ["[a\nb]", "Remove line breaks inside […]."],
    ["[a,\nb]", "Remove line breaks inside […]."],
  ])("%j can't be saved: %s", (label, problem) => {
    expect(optionProblem(optionsFor(label), 0)).toBe(problem);
  });

  it("can't be saved twice in different spellings, nor with multiple values", () => {
    const twice = optionsFor("[a, b]", "[a,b]", "[b, a]");
    expect([0, 1, 2].map((i) => optionProblem(twice, i))).toEqual([...Array<string>(2).fill("Another option already has this label."), null]);
    expect(optionProblem(optionsFor("[a, b]"), 0, true)).toBe("Add each item as its own option, without the brackets.");
    expect(validateProperties([{ name: "teams", options: optionsFor("[a, b]") }])).toBeNull();
    expect(validateProperties([{ name: "teams", options: optionsFor("[a, b]"), multi: true }])).not.toBeNull();
  });
});

describe("multiple values", () => {
  const options = optionsFor("eng", "product", "2");
  const [eng, product, two] = options as [DropdownOption, DropdownOption, DropdownOption];

  it.each([undefined, null, "", []])("counts %j as empty, in both modes", (value) => {
    expect(matchMulti(value, options)).toEqual([]);
    expect(matchOption(value, options)).toEqual({ kind: "empty" });
  });

  it("matches each item on its own, in the note's order, and takes a single value as one item", () => {
    expect(matchMulti(["product", "ops", 2, "", null, ["eng"]], options)).toEqual([
      { kind: "option", index: 1, option: product },
      { kind: "unknown", raw: "ops" },
      { kind: "option", index: 2, option: two },
      { kind: "unknown", raw: "" },
      { kind: "unknown", raw: null },
      { kind: "unknown", raw: ["eng"] },
    ]);
    expect(matchMulti("eng", options)).toEqual([{ kind: "option", index: 0, option: eng }]);
  });

  it.each<[string, unknown, DropdownOption, unknown[] | null]>([
    ["adds to nothing", null, eng, ["eng"]],
    ["adds at the end", ["product"], eng, ["product", "eng"]],
    ["adds a whole number as a number", ["eng"], two, ["eng", 2]],
    ["adds next to a single value", "product", eng, ["product", "eng"]],
    ["removes every copy", ["eng", "product", "eng"], eng, ["product"]],
    ["removes a number written as text", ["eng", "2"], two, ["eng"]],
    ["keeps items without an option", ["ops", { a: 1 }, "eng", null], eng, ["ops", { a: 1 }, null]],
    ["gives null for the last item", ["eng"], eng, null],
    ["gives null for a single value", "eng", eng, null],
  ])("toggling an option %s", (_what, value, option, expected) => {
    const before = structuredClone(value);
    expect(toggleMultiOption(value, option)).toEqual(expected);
    expect(value).toEqual(before);
  });
});

describe("textColorFor", () => {
  it.each(DEFAULT_PRIORITY_OPTIONS.map((option) => [option.label, option.color] as const))(
    "gives AA-readable text on %s (%s)",
    (_label, color) => {
      expect(contrastRatio(color, textColorFor(color))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("uses white on the two darkest defaults and dark text on the rest", () => {
    expect(DEFAULT_PRIORITY_OPTIONS.map((option) => textColorFor(option.color))).toEqual([
      LIGHT_TEXT,
      LIGHT_TEXT,
      DARK_TEXT,
      DARK_TEXT,
      DARK_TEXT,
      DARK_TEXT,
    ]);
  });

  it("handles the extremes", () => {
    expect(textColorFor("#000000")).toBe(LIGHT_TEXT);
    expect(textColorFor("#ffffff")).toBe(DARK_TEXT);
  });

  it("reaches AA on mid gray, where white falls short", () => {
    expect(contrastRatio("#777777", LIGHT_TEXT)).toBeLessThan(4.5);
    expect(textColorFor("#777777")).toBe(DARK_TEXT);
    expect(contrastRatio("#777777", DARK_TEXT)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("validateOptions", () => {
  it("accepts the defaults, a single option, and labels that differ only in case or spacing", () => {
    expect(validateOptions(DEFAULT_PRIORITY_OPTIONS)).toBeNull();
    expect(validateOptions([now])).toBeNull();
    expect(validateOptions([now, { ...now, label: "now" }, { ...now, label: "Now " }])).toBeNull();
  });

  it.each([
    ["an empty list", [], "Keep at least one option."],
    ["a blank label", [now, { ...now, label: "" }], "Enter a label."],
    ["a whitespace-only label", [now, { ...now, label: " \t" }], "Enter a label."],
    ["a duplicate label", [now, { label: "Now", color: "#abcdef" }], "Another option already has this label."],
    ["a short color", [{ ...now, color: "#abc" }], "Pick a color."],
    ["a named color", [{ ...now, color: "pink" }], "Pick a color."],
  ])("rejects %s", (_name, options, problem) => {
    expect(validateOptions(options)).toBe(problem);
  });
});

describe("optionProblem", () => {
  it("reports a duplicate label on both options that share it, and only on those", () => {
    const options = ["Now", "Later", "Now"].map((label) => ({ label, color: "#123456" }));
    const duplicate = "Another option already has this label.";
    expect(options.map((_option, index) => optionProblem(options, index))).toEqual([duplicate, null, duplicate]);
  });
});

describe("moveItem", () => {
  const byLabel: Record<string, DropdownOption> = {
    a: { label: "a", color: "#aaaaaa" },
    b: { label: "b", color: "#bbbbbb" },
    c: { label: "c", color: "#cccccc" },
  };
  const inOrder = (labels: string) => [...labels].map((label) => byLabel[label]);
  const options = Object.values(byLabel);

  it.each([
    ["up", 1, 0, "bac"],
    ["down", 1, 2, "acb"],
    ["first to last", 0, 2, "bca"],
    ["last to first", 2, 0, "cab"],
    ["first past the top", 0, -1, "abc"],
    ["last past the bottom", 2, 3, "abc"],
    ["from out of range", 5, 0, "abc"],
  ])("moves %s", (_name, from, to, expected) => {
    expect(moveItem(options, from, to)).toEqual(inOrder(expected));
  });

  it("doesn't change its input", () => {
    const before = structuredClone(options);
    moveItem(options, 0, 2);
    expect(options).toEqual(before);
  });
});

describe("newOption", () => {
  it("picks the first free label, so the longer list stays valid", () => {
    const options = [...DEFAULT_PRIORITY_OPTIONS];
    for (let i = 0; i < 3; i++) options.push(newOption(options));
    expect(options.slice(-3).map((option) => option.label)).toEqual(["New option", "New option 2", "New option 3"]);
    expect(validateOptions(options)).toBeNull();
  });

  it("fills a gap in the numbering and takes the last option's color", () => {
    const options = [{ label: "New option", color: "#111111" }, { label: "New option 3", color: "#333333" }];
    expect(newOption(options)).toEqual({ label: "New option 2", color: "#333333" });
  });
});

const named = (...names: string[]) => names.map((name) => ({ name, options: [now] }));

describe("propertyNameProblem", () => {
  it.each([
    ["an empty name", "", "Enter a property name."],
    ["a whitespace-only name", " \t", "Enter a property name."],
    ["a leading space", " status", "Remove the spaces around the name."],
    ["a trailing space", "status ", "Remove the spaces around the name."],
    ["a name with a space inside", "due status", null],
  ])("checks %s", (_name, name, problem) => {
    expect(propertyNameProblem(named("priority", name), 1)).toBe(problem);
  });

  it("reports names that differ only in case on both properties, and only on those", () => {
    const properties = named("Status", "priority", "status");
    const duplicate = "Another property already has this name.";
    expect(properties.map((_property, index) => propertyNameProblem(properties, index))).toEqual([duplicate, null, duplicate]);
  });

  it("reports a property that doesn't exist", () => {
    expect(propertyNameProblem([], 0)).toBe("There is no such property.");
  });
});

describe("validateProperties", () => {
  it("accepts no properties, and several with the same options", () => {
    expect(validateProperties([])).toBeNull();
    expect(validateProperties(named("priority", "Status"))).toBeNull();
  });

  it("checks every property's name and options", () => {
    expect(validateProperties(named("priority", " "))).toBe("Enter a property name.");
    expect(validateProperties([...named("priority"), { name: "status", options: [] }])).toBe("Keep at least one option.");
    expect(validateProperties([...named("priority"), { name: "status", options: [now, now] }])).toBe(
      "Another option already has this label.",
    );
  });
});

describe("findProperty", () => {
  const properties = named("priority", "Status");

  it.each([
    ["status", "Status"],
    ["STATUS", "Status"],
    ["Priority", "priority"],
    ["stat", undefined],
    ["", undefined],
  ])("finds the property for the key %j", (key, name) => {
    expect(findProperty(properties, key)?.name).toBe(name);
  });
});

describe("settingsFromData", () => {
  it("keeps valid saved properties", () => {
    const properties = [
      { name: "Status", options: [now, { label: "Later", color: "#ABCDEF" }] },
      { name: "priority", options: [now] },
    ];
    expect(settingsFromData({ properties })).toEqual({ properties });
  });

  it("keeps whether a property allows multiple values, and leaves out false", () => {
    const saved = (multi: unknown) => ({ properties: [{ name: "teams", options: [now], multi }] });
    expect(settingsFromData(saved(true))).toEqual(saved(true));
    expect(settingsFromData(saved(false)).properties[0]).not.toHaveProperty("multi");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(settingsFromData(saved("yes"))).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps labels in brackets that were saved as text and can't be saved now, which still match that text", () => {
    const options = ["[a,,b]", "[]", "[a,b]", "[a, b]"].map((label) => ({ ...now, label }));
    const saved = { properties: [...named("priority"), { name: "status", options }] };
    expect(settingsFromData(saved)).toEqual(saved);
    expect(validateProperties(saved.properties)).toBe("Remove empty items inside […].");
    expect(matchOption("[a,,b]", options)).toMatchObject({ kind: "option", index: 0 });
    expect(matchOption("[]", options)).toMatchObject({ kind: "option", index: 1 });
  });

  it("keeps an empty list, so removing every property survives a restart", () => {
    expect(settingsFromData({ properties: [] })).toEqual({ properties: [] });
  });

  const withOptions = (...options: unknown[]) => ({ properties: [{ name: "status", options }] });
  it.each<[string, unknown]>([
    ["no data", null],
    ["no properties", {}],
    ["the old plugin's levels", { levels: [now] }],
    ["null properties", { properties: null }],
    ["non-array properties", { properties: "status" }],
    ["a null property", { properties: [null] }],
    ["a missing name", { properties: [{ options: [now] }] }],
    ["a blank name", { properties: named(" ") }],
    ["two names that differ only in case", { properties: named("status", "Status") }],
    ["missing options", { properties: [{ name: "status" }] }],
    ["no options", withOptions()],
    ["one bad property among good ones", { properties: [...named("priority"), { name: "status", options: [] }] }],
    ["a short color", withOptions({ label: "Now", color: "#000" })],
    ["a named color", withOptions({ label: "Now", color: "pink" })],
    ["a missing color", withOptions({ label: "Now" })],
    ["an empty label", withOptions({ label: "", color: "#123456" })],
    ["a whole-list label with multiple values on", { properties: [{ name: "teams", options: [{ ...now, label: "[a, b]" }], multi: true }] }],
  ])("falls back to the defaults with %s", (_name, data) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(settingsFromData(data)).toEqual(DEFAULT_SETTINGS);
  });

  it("gives out a copy of the defaults", () => {
    settingsFromData(null).properties.length = 0;
    expect(settingsFromData(null).properties).toHaveLength(1);
  });
});
