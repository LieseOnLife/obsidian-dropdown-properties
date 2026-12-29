import type { App } from "obsidian";

/**
 * Every text value that the vault's notes have for a property, once each, in natural order ("2 - High"
 * before "10 - Low"). Numbers, checkboxes and lists are left out, because a label only ever matches text,
 * and so is text with line breaks, which Settings' one-line fields can't show.
 */
export function labelsInNotes(app: App, name: string): string[] {
  const lowerName = name.toLowerCase();
  const labels = new Set<string>();
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter: Record<string, unknown> = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    for (const key in frontmatter) {
      const value = frontmatter[key];
      if (typeof value !== "string" || value.trim() === "" || /[\r\n]/.test(value) || key.toLowerCase() !== lowerName) continue;
      labels.add(value);
    }
  }
  return [...labels].sort(new Intl.Collator(undefined, { numeric: true }).compare);
}
