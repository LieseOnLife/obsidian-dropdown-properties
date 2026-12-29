import { DEFAULT_PRIORITY_OPTIONS, isDropdownProperty, validateProperties, type DropdownProperty } from "./options";

export interface DropdownPropertiesSettings {
  properties: DropdownProperty[];
}

export const DEFAULT_SETTINGS: DropdownPropertiesSettings = {
  properties: [{ name: "priority", options: DEFAULT_PRIORITY_OPTIONS.map((option) => ({ ...option })) }],
};

/** Settings from saved `data.json`, falling back to the defaults unless every saved property can be used. No properties is fine. */
export function settingsFromData(data: unknown): DropdownPropertiesSettings {
  const properties = (data as { properties?: unknown } | null)?.properties;
  if (Array.isArray(properties) && properties.every(isDropdownProperty) && validateProperties(properties, true) === null) {
    return {
      properties: properties.map(({ name, options, multi }) => ({
        name,
        options: options.map(({ label, color }) => ({ label, color })),
        ...(multi && { multi }),
      })),
    };
  }
  if (properties !== undefined) console.warn("Dropdown Properties: saved properties are invalid, using the defaults");
  return structuredClone(DEFAULT_SETTINGS);
}

/** The property configured for a frontmatter key, matched case-insensitively. */
export function findProperty(properties: readonly DropdownProperty[], key: string): DropdownProperty | undefined {
  const lowerKey = key.toLowerCase();
  return properties.find((property) => property.name.toLowerCase() === lowerKey);
}
