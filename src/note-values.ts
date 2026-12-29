import type { App } from "obsidian";
import { labelOf } from "./options";

/**
 * The label of every text, true/false and whole-number value that the vault's notes have for a property, once
 * each, in natural order ("2 - High" before "10 - Low"). Other values have no label, and text with line breaks
 * is left out because Settings' one-line fields can't show it.
 */
export function labelsInNotes(app: App, name: string): string[] {
  const lowerName = name.toLowerCase();
  const labels = new Set<string>();
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter: Record<string, unknown> = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    for (const key in frontmatter) {
      if (key.toLowerCase() !== lowerName) continue;
      const label = labelOf(frontmatter[key]);
      if (label !== null && label.trim() !== "" && !/[\r\n]/.test(label)) labels.add(label);
    }
  }
  return [...labels].sort(new Intl.Collator(undefined, { numeric: true }).compare);
}
