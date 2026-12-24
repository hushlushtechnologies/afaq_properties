import { NextResponse } from "next/server";
import { compareWithWebsite } from "@/lib/inventory/compare";
import { parseSnapshot } from "@/lib/inventory/contract";
import {
  getInventorySettings,
  readInventoryEndpoint,
} from "@/lib/inventory/test-connection";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const headers = { "Cache-Control": "no-store" };

/**
 * Compares the CRM's private drafts with the website's own properties. It does
 * not exist on the live website.
 */
export async function GET() {
  if (process.env.VERCEL_ENV === "production") {
    return new NextResponse(null, { status: 404, headers });
  }
  const config = getInventorySettings("INVENTORY_DRAFT");
  if ("problems" in config) {
    return NextResponse.json(
      { status: "error", code: "not_configured", problems: config.problems },
      { status: 503, headers },
    );
  }

  const { body, ...result } = await readInventoryEndpoint(
    "drafts",
    config.settings,
  );
  console.info(
    "[inventory] drafts",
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
  const comparison = compareWithWebsite(parseSnapshot("drafts", body));
  const isSame =
    comparison.differences.length === 0 &&
    comparison.missingInCrm.length === 0 &&
    comparison.onlyInCrm.length === 0;
  return NextResponse.json(
    { status: isSame ? "same" : "different", ...comparison },
    { headers },
  );
}
