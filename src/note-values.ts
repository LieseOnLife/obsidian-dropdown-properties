import type { App } from "obsidian";

/** Keeps a free-text property, like a title, from filling Settings with a row per note. */
const MAX_LABELS = 20;

/**
 * The text values that the vault's notes have for a property, in natural order ("2 - High" before
 * "10 - Low"). Past `MAX_LABELS` only the most used are kept. Numbers, checkboxes and lists are left
 * out, because a label only ever matches text.
 */
export function labelsInNotes(app: App, name: string): string[] {
  const lowerName = name.toLowerCase();
  const uses = new Map<string, number>();
  for (const file of app.vault.getMarkdownFiles()) {
    const frontmatter: Record<string, unknown> = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    for (const key in frontmatter) {
      const value = frontmatter[key];
      if (typeof value !== "string" || value.trim() === "" || key.toLowerCase() !== lowerName) continue;
      uses.set(value, (uses.get(value) ?? 0) + 1);
    }
  }
  const { compare } = new Intl.Collator(undefined, { numeric: true });
  return [...uses]
    .sort(([a, usesA], [b, usesB]) => usesB - usesA || compare(a, b))
    .slice(0, MAX_LABELS)
    .map(([label]) => label)
    .sort(compare);
}
