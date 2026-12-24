import communitiesData from "@/data/hero/community.json";
import { getCommunityName } from "@/lib/properties";
import { Emirate, Property } from "@/types/property";
import { Community } from "@/types/community";

/**
 * Returns communities explicitly marked "featured" within a given emirate,
 * regardless of whether a property references them yet — matches how a
 * content editor would toggle "Featured Community" in Sanity. Defaults to
 * Dubai + a max of 5 per current homepage requirement.
 */
export function getFeaturedCommunities(
  emirate: Emirate = "dubai",
  limit = 5,
): Community[] {
  const communities = communitiesData as Community[];
  return communities
    .filter((c) => c.emirate === emirate && c.featured)
    .slice(0, limit);
}

export function getCommunitiesForEmirate(emirate: Emirate): Community[] {
  const communities = communitiesData as Community[];
  return communities.filter((c) => c.emirate === emirate);
}

/** Every community we list in an emirate, plus any that only a property names. */
export function getCommunityOptions(
  emirate: Emirate,
  properties: Property[],
): { value: string; label: string }[] {
  const names = new Map(
    getCommunitiesForEmirate(emirate).map((c) => [c.slug, c.name]),
  );
  for (const property of properties) {
    if (property.emirate !== emirate) continue;
    names.set(property.community, getCommunityName(property));
  }
  return Array.from(names, ([value, label]) => ({ value, label }));
}
