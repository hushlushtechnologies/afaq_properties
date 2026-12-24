import "server-only";
import { NextResponse } from "next/server";
import { compareWithWebsite } from "./compare";
import { parseSnapshot } from "./contract";
import { getInventorySettings, readInventoryEndpoint } from "./test-connection";

const headers = { "Cache-Control": "no-store" };

const PREFIXES = {
  drafts: "INVENTORY_DRAFT",
  live: "INVENTORY_LIVE",
} as const;

/**
 * Compares one of the CRM's lists with the website's own properties. It does not
 * exist on the live website.
 */
export async function replyWithComparison(endpoint: keyof typeof PREFIXES) {
  if (process.env.VERCEL_ENV === "production") {
    return new NextResponse(null, { status: 404, headers });
  }
  const config = getInventorySettings(PREFIXES[endpoint]);
  if ("problems" in config) {
    return NextResponse.json(
      { status: "error", code: "not_configured", problems: config.problems },
      { status: 503, headers },
    );
  }

  const { body, ...result } = await readInventoryEndpoint(
    endpoint,
    config.settings,
  );
  console.info(
    `[inventory] ${endpoint}`,
    JSON.stringify({ status: result.status, problem: result.problem }),
  );
  if (result.problem) {
    return NextResponse.json(
      {
        ...result,
        status: "error",
        crmStatus: result.status,
        // The CRM's own words, when it refuses.
        ...(result.problem === "refused" && { reply: body }),
      },
      { headers },
    );
  }
  const comparison = compareWithWebsite(parseSnapshot(endpoint, body));
  const isSame =
    comparison.differences.length === 0 &&
    comparison.missingInCrm.length === 0 &&
    comparison.onlyInCrm.length === 0;
  return NextResponse.json(
    { status: isSame ? "same" : "different", ...comparison },
    { headers },
  );
}
