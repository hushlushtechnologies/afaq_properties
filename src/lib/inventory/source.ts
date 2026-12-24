import "server-only";
import { parseSnapshot, type InventoryProperty } from "./contract";
import {
  getInventoryTestSettings,
  readInventoryEndpoint,
} from "./test-connection";
import { getAllPublishedProperties } from "@/lib/properties";
import { SITE_URL } from "@/lib/site";
import type { Property } from "@/types/property";

/** Shown until the CRM team confirms the address of its approved images. */
const PLACEHOLDER_IMAGE = "/assets/community/downtown.jpg";

/** Our own files, as a path. Null for any other address: none is approved yet. */
function toOwnPath(url: string | null | undefined): string | null {
  if (!url) return null;
  const { origin, pathname } = new URL(url);
  return origin === new URL(SITE_URL).origin ? pathname : null;
}

function toProperty(item: InventoryProperty): Property {
  return {
    id: item.id,
    name: item.name,
    slug: item.slug,
    publishStatus: item.publishStatus,
    featured: item.featured,
    displayOrder: item.displayOrder,
    featuredImage: toOwnPath(item.featuredImage) ?? PLACEHOLDER_IMAGE,
    propertyImage: toOwnPath(item.propertyImage) ?? PLACEHOLDER_IMAGE,
    gallery: item.gallery.flatMap((url) => toOwnPath(url) ?? []),
    brochurePdf: toOwnPath(item.brochurePdf) ?? undefined,
    emirate: item.emirate,
    community: item.community,
    bookingStatus: item.bookingStatus ?? undefined,
    status: item.status,
    category: item.category,
    developer: item.developer,
    startingPrice: item.startingPrice,
    areaSqFt: item.areaSqFt,
    // The website already lists units beyond the ones in its type.
    availableUnits: item.availableUnits.map((unit) => ({
      type: unit.type,
      startingPrice: unit.startingPrice ?? undefined,
    })) as Property["availableUnits"],
  };
}

/**
 * The properties the pages show, in display order. The live website always uses
 * its own list. Elsewhere, the CRM's dummy inventory is used once both
 * INVENTORY_TEST_ settings are present.
 *
 * Throws when the CRM's list cannot be read or is not complete. The pages
 * refresh in the background, so Next.js then keeps the last good page. An empty
 * but complete list is a valid answer and shows no properties.
 */
export async function getWebsiteProperties(): Promise<Property[]> {
  if (process.env.VERCEL_ENV === "production") {
    return getAllPublishedProperties();
  }
  const config = getInventoryTestSettings();
  if ("problems" in config) return getAllPublishedProperties();

  const result = await readInventoryEndpoint("properties", config.settings);
  if (result.problem) {
    throw new Error(`[inventory] not refreshed: ${result.problem}`);
  }
  return parseSnapshot(result.body)
    .map(toProperty)
    .sort((a, b) => a.displayOrder - b.displayOrder);
}
