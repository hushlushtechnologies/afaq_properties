import "server-only";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { parseSnapshot, type InventoryProperty } from "./contract";
import { getInventorySettings, readInventoryEndpoint } from "./test-connection";
import { getAllPublishedProperties } from "@/lib/properties";
import { SITE_URL } from "@/lib/site";
import type { Property } from "@/types/property";

/** Shown until the CRM team confirms the address of its approved images. */
const PLACEHOLDER_IMAGE = "/assets/community/downtown.jpg";

/** Our own files, as a path. Null for any other address: none is approved yet. */
export function toOwnPath(url: string | null | undefined): string | null {
  if (!url) return null;
  const { origin, pathname } = new URL(url);
  return origin === new URL(SITE_URL).origin ? pathname : null;
}

function toProperty(item: InventoryProperty): Property {
  return {
    id: item.id,
    name: item.name,
    slug: item.slug,
    // Drafts only ever reach the private test site, which shows them all.
    publishStatus: "published",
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
    areaSqFt: item.areaSqFt ?? 0,
    // The website already lists units beyond the ones in its type.
    availableUnits: item.availableUnits.map((unit) => ({
      type: unit.type,
      startingPrice: unit.startingPrice ?? undefined,
    })) as Property["availableUnits"],
  };
}

/**
 * The properties the pages show, in display order. The live website always uses
 * its own list. Elsewhere, the CRM's private drafts are used once both
 * INVENTORY_DRAFT_ settings are present, or else its dummy inventory with the
 * INVENTORY_TEST_ settings.
 *
 * Throws when the CRM's list cannot be read or is not complete. The pages
 * refresh in the background, so Next.js then keeps the last good page. An empty
 * but complete list is a valid answer and shows no properties. A build has no last
 * good page, so it uses our own list and /api/inventory/drafts shows the fault.
 */
export async function getWebsiteProperties(): Promise<Property[]> {
  if (process.env.VERCEL_ENV === "production") {
    return getAllPublishedProperties();
  }
  let endpoint: "drafts" | "properties" = "drafts";
  let config = getInventorySettings("INVENTORY_DRAFT");
  if ("problems" in config) {
    endpoint = "properties";
    config = getInventorySettings("INVENTORY_TEST");
  }
  if ("problems" in config) return getAllPublishedProperties();

  const result = await readInventoryEndpoint(endpoint, config.settings);
  if (result.problem) {
    const message = `[inventory] not refreshed: ${endpoint} ${result.problem}`;
    if (process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD) {
      throw new Error(message);
    }
    console.warn(message);
    return getAllPublishedProperties();
  }
  const list = parseSnapshot(endpoint, result.body);
  console.info(`[inventory] page list: ${endpoint}, ${list.length}`);
  return list.map(toProperty).sort((a, b) => a.displayOrder - b.displayOrder);
}
