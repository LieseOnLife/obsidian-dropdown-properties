import type { App } from "obsidian";
import { formatPresetList, isListLabel, labelOf } from "./options";

/** The label of one text, true/false or whole-number value, or null if no option can have or show it. */
function scalarLabel(value: unknown): string | null {
  const label = labelOf(value);
  return label === null || label.trim() === "" || /[\r\n]/.test(label) || isListLabel(label) ? null : label;
}

/**
 * The label of every value that the vault's notes have for a property, once each, in natural order ("2 - High"
 * before "10 - Low"). A list gives one `[…]` label, or with `multi` the label of each of its items. Values that
 * no option can stand for are left out, and so is text with line breaks, which Settings' one-line fields can't show.
 */
export function labelsInNotes(app: App, name: string, multi = false): string[] {
  const lowerName = name.toLowerCase();
  const labels = new Set<string>();
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter: Record<string, unknown> = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    for (const key in frontmatter) {
      if (key.toLowerCase() !== lowerName) continue;
      const value = frontmatter[key];
      const found = !Array.isArray(value) ? [scalarLabel(value)] : multi ? value.map(scalarLabel) : [formatPresetList(value)];
      for (const label of found) if (label !== null) labels.add(label);
    }
  }
  return [...labels].sort(new Intl.Collator(undefined, { numeric: true }).compare);
}
