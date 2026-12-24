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
    communityName: item.communityName ?? undefined,
    bookingStatus: item.bookingStatus ?? undefined,
    status: item.status,
    category: item.category,
    developer: item.developer,
    developerName: item.developerName ?? undefined,
    startingPrice: item.startingPrice,
    areaSqFt: item.areaSqFt ?? 0,
    // The website already lists units beyond the ones in its type.
    availableUnits: item.availableUnits.map((unit) => ({
      type: unit.type,
      startingPrice: unit.startingPrice ?? undefined,
    })) as Property["availableUnits"],
  };
}

/** The owner's switch. Only the exact value "true" turns the live feed on. */
const isLiveFeedOn = () => process.env.INVENTORY_LIVE_ENABLED === "true";

/**
 * The CRM list in use, or null for our own. The live website can use only the
 * live feed. Throws when that feed is on but its settings are wrong.
 */
function getFeed() {
  if (isLiveFeedOn()) {
    const live = getInventorySettings("INVENTORY_LIVE");
    if ("settings" in live) {
      return { endpoint: "live", settings: live.settings } as const;
    }
    const problems = live.problems.map((p) => `${p.setting} ${p.problem}`);
    throw new Error(`[inventory] not configured: ${problems.join(", ")}`);
  }
  if (process.env.VERCEL_ENV === "production") return null;
  const drafts = getInventorySettings("INVENTORY_DRAFT");
  if ("settings" in drafts) {
    return { endpoint: "drafts", settings: drafts.settings } as const;
  }
  const dummies = getInventorySettings("INVENTORY_TEST");
  return "settings" in dummies
    ? ({ endpoint: "properties", settings: dummies.settings } as const)
    : null;
}

/** Throws when the CRM's list cannot be read or is not complete. */
async function readFeed(
  { endpoint, settings }: NonNullable<ReturnType<typeof getFeed>>,
  timeoutMs?: number,
): Promise<Property[]> {
  const result = await readInventoryEndpoint(endpoint, settings, timeoutMs);
  if (result.problem) {
    throw new Error(`[inventory] not refreshed: ${endpoint} ${result.problem}`);
  }
  const list = parseSnapshot(endpoint, result.body);
  console.info(`[inventory] list: ${endpoint}, ${list.length}`);
  return list.map(toProperty).sort((a, b) => a.displayOrder - b.displayOrder);
}

/**
 * The properties the pages show, in display order: the CRM's published ones when
 * INVENTORY_LIVE_ENABLED is "true". Otherwise the live website uses its own list.
 * Elsewhere, the CRM's private drafts are used once both INVENTORY_DRAFT_ settings
 * are present, or else its dummy inventory with the INVENTORY_TEST_ settings.
 *
 * Throws when the CRM's list cannot be read or is not complete. The pages
 * refresh in the background, so Next.js then keeps the last good page. A build
 * has no last good page. With the live feed on it fails, so the version already
 * online stays; for a test feed it uses our own list instead.
 */
export async function getWebsiteProperties(): Promise<Property[]> {
  const feed = getFeed();
  if (!feed) return getAllPublishedProperties();
  try {
    return await readFeed(feed);
  } catch (error) {
    const isBuild = process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD;
    if (isLiveFeedOn() || !isBuild) throw error;
    console.warn(error instanceof Error ? error.message : "[inventory] failed");
    return getAllPublishedProperties();
  }
}

export interface EnquiryProperties {
  /** What the pages show now. */
  current: Property[];
  /** Also those a visitor may still see on a page opened earlier. */
  known: Property[];
}

const REFRESH_MS = 5 * 60_000;
const RETRY_MS = 10_000;
/** An enquiry must not wait long for the CRM. */
const ENQUIRY_TIMEOUT_MS = 4_000;

let latest: EnquiryProperties | null = null;
let startedAt = 0;
let reading: Promise<void> | null = null;

async function refresh() {
  try {
    const feed = getFeed();
    if (!feed) return;
    const current = await readFeed(feed, ENQUIRY_TIMEOUT_MS);
    const ids = new Set(current.map(({ id }) => id));
    const earlier = latest?.known ?? getAllPublishedProperties();
    latest = {
      current,
      known: [...current, ...earlier.filter(({ id }) => !ids.has(id))],
    };
  } catch (error) {
    // The enquiry still goes ahead with the last list.
    console.warn(error instanceof Error ? error.message : "[inventory] failed");
  } finally {
    reading = null;
  }
}

/**
 * The properties an enquiry may be about. Never throws. It asks the CRM again
 * when the list is old, or when the enquiry names a property that is not in it.
 */
export async function getEnquiryProperties(
  isKnown: (known: Property[]) => boolean,
): Promise<EnquiryProperties> {
  const own = getAllPublishedProperties();
  if (process.env.VERCEL_ENV === "production" && !isLiveFeedOn()) {
    return { current: own, known: own };
  }

  const age = Date.now() - startedAt;
  const isOld = age > REFRESH_MS;
  if (
    !reading &&
    (isOld || (age > RETRY_MS && !isKnown(latest?.known ?? own)))
  ) {
    startedAt = Date.now();
    reading = refresh();
  }
  if (reading) await reading;
  return latest ?? { current: own, known: own };
}
