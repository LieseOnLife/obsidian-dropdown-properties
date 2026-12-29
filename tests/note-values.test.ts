import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import { labelsInNotes } from "../src/note-values";

/** A vault with one note per entry; undefined is a note without frontmatter. */
function vault(...notes: (Record<string, unknown> | undefined)[]): App {
  return {
    vault: { getMarkdownFiles: () => notes.map((_, i) => i) },
    // Obsidian has no cache at all for a note it hasn't read yet.
    metadataCache: { getFileCache: (i: number) => (i === 0 ? null : { frontmatter: notes[i] }) },
  } as unknown as App;
}
const status = (...values: unknown[]) => vault(undefined, undefined, ...values.map((value) => ({ status: value, other: "no" })));

describe("labelsInNotes", () => {
  it("lists each text value once, in natural order, keeping spaces and capitals", () => {
    expect(labelsInNotes(status("10 - Low", "2 - High", "open", "Open", "open", " done"), "status").sort()).toEqual(
      [" done", "10 - Low", "2 - High", "Open", "open"].sort(),
    );
    expect(labelsInNotes(status("10 - Low", "2 - High", "1 - Top"), "status")).toEqual(["1 - Top", "2 - High", "10 - Low"]);
  });

  it("lists whole numbers and true/false with the text, once for the same label", () => {
    expect(labelsInNotes(status(10, 2, "2", -1, false, true, "true", 0), "status").sort()).toEqual(["-1", "0", "10", "2", "false", "true"]);
    expect(labelsInNotes(status(10, 2, 1), "status")).toEqual(["1", "2", "10"]);
  });

  it("leaves out values that no label can match or show", () => {
    const values = ["", "  ", null, 2.5, NaN, Infinity, 2 ** 53, ["open"], [2], { a: "b" }, "In\nprogress", "open\n"];
    expect(labelsInNotes(status(...values), "status")).toEqual([]);
  });

  it("matches the property name in any letter case, like the pills do", () => {
    const app = vault(undefined, { Status: "a" }, { STATUS: "b" }, { stat: "c" });
    expect(labelsInNotes(app, "status")).toEqual(["a", "b"]);
    expect(labelsInNotes(app, "sTATUS")).toEqual(["a", "b"]);
  });

  it("keeps every value, however many there are", () => {
    const values = Array.from({ length: 60 }, (_, i) => `value ${i + 1}`);
    expect(labelsInNotes(status(...values), "status")).toEqual(values);
  });
});
