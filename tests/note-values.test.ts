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

  it("leaves out values that no label can match", () => {
    expect(labelsInNotes(status("", "  ", null, 2, true, ["open"], { a: "b" }), "status")).toEqual([]);
  });

  it("matches the property name in any letter case, like the pills do", () => {
    expect(labelsInNotes(vault(undefined, { Status: "a" }, { STATUS: "b" }, { stat: "c" }), "status")).toEqual(["a", "b"]);
  });

  it("keeps the 20 most used values", () => {
    const rare = Array.from({ length: 25 }, (_, i) => `rare ${i + 1}`);
    const labels = labelsInNotes(status(...rare, "z", "z"), "status");
    expect(labels).toEqual([...rare.slice(0, 19), "z"]);
  });
});
