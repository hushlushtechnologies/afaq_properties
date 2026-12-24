import "server-only";
import type { InventoryProperty } from "./contract";
import { toOwnPath } from "./source";
import { getDeveloperLabel } from "@/lib/developers";
import { getAllPublishedProperties, getCommunityLabel } from "@/lib/properties";
import type { Property } from "@/types/property";

export interface InventoryDifference {
  id: string;
  field: string;
  crm: unknown;
  website: unknown;
}

/** Our own files as a path, however they are written. Others stay as they are. */
function file(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith("/") ? url : (toOwnPath(url) ?? url);
}

/** The fields visitors can see. Both sides write "none" and "unknown" differently. */
function toComparable(item: InventoryProperty | Property) {
  return {
    slug: item.slug,
    name: item.name,
    featured: item.featured,
    displayOrder: item.displayOrder,
    featuredImage: file(item.featuredImage),
    propertyImage: file(item.propertyImage),
    gallery: item.gallery.map(file),
    brochurePdf: file(item.brochurePdf),
    emirate: item.emirate,
    community: item.community,
    bookingStatus: item.bookingStatus ?? "none",
    status: item.status,
    category: item.category,
    developer: item.developer,
    startingPrice: item.startingPrice,
    areaSqFt: item.areaSqFt ?? 0,
    availableUnits: (item.availableUnits ?? []).map(
      ({ type, startingPrice }) => ({
        type,
        startingPrice: startingPrice ?? null,
      }),
    ),
  };
}

/** Every difference between the CRM's list and the website's own properties. */
export function compareWithWebsite(items: InventoryProperty[]) {
  const own = getAllPublishedProperties();
  const ownById = new Map(own.map((property) => [property.id, property]));
  const crmIds = new Set(items.map(({ id }) => id));
  const differences: InventoryDifference[] = [];

  for (const item of items) {
    const property = ownById.get(item.id);
    if (!property) continue;
    const crm: Record<string, unknown> = {
      ...toComparable(item),
      communityName: item.communityName ?? null,
      developerName: item.developerName ?? null,
    };
    const website: Record<string, unknown> = {
      ...toComparable(property),
      communityName: getCommunityLabel(property.community),
      developerName: getDeveloperLabel(property.developer),
    };
    for (const field of Object.keys(website)) {
      if (JSON.stringify(crm[field]) !== JSON.stringify(website[field])) {
        differences.push({
          id: item.id,
          field,
          crm: crm[field],
          website: website[field],
        });
      }
    }
  }
  return {
    crmCount: items.length,
    websiteCount: own.length,
    missingInCrm: own.filter(({ id }) => !crmIds.has(id)).map(({ id }) => id),
    onlyInCrm: items.filter(({ id }) => !ownById.has(id)).map(({ id }) => id),
    differences,
  };
}
