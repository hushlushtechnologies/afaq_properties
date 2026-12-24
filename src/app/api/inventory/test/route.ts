import { NextResponse } from "next/server";
import {
  checkInventoryTestApi,
  getInventorySettings,
} from "@/lib/inventory/test-connection";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const headers = { "Cache-Control": "no-store" };

/**
 * Connection check for the CRM's dummy inventory. It does not exist on the live
 * website. The pages get their properties from src/lib/inventory/source.ts.
 */
export async function GET() {
  if (process.env.VERCEL_ENV === "production") {
    return new NextResponse(null, { status: 404, headers });
  }
  const config = getInventorySettings("INVENTORY_TEST");
  if ("problems" in config) {
    return NextResponse.json(
      {
        status: "error",
        code: "not_configured",
        problems: config.problems,
      },
      { status: 503, headers },
    );
  }

  const results = await checkInventoryTestApi(config.settings);
  console.info(
    "[inventory] test",
    JSON.stringify(
      results.map(({ endpoint, status, durationMs, problem }) => ({
        endpoint,
        status,
        durationMs,
        problem,
      })),
    ),
  );
  const isOk = results.every((result) => !result.problem);
  return NextResponse.json(
    { status: isOk ? "ok" : "error", results },
    { headers },
  );
}
