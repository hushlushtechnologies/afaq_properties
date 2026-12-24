import developersData from "@/data/hero/developers.json";
import type { Developer } from "@/types/developer";
import type { Property } from "@/types/property";

export function getAllDevelopers(): Developer[] {
  return developersData as Developer[];
}

export function getDeveloperLabel(slug: string): string {
  const developers = developersData as Developer[];
  return developers.find((d) => d.slug === slug)?.name ?? slug;
}

/** The CRM's name for the developer, or ours when it gives none. */
export function getDeveloperName(property: Property): string {
  return property.developerName ?? getDeveloperLabel(property.developer);
}

/** Every developer we list, plus any that only a property names. */
export function getDeveloperOptions(
  properties: Property[],
): { value: string; label: string }[] {
  const names = new Map(getAllDevelopers().map((d) => [d.slug, d.name]));
  for (const property of properties) {
    names.set(property.developer, getDeveloperName(property));
  }
  return Array.from(names, ([value, label]) => ({ value, label }));
}
