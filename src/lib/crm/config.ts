import "server-only";

import { mockCrmContract, officialCrmContract } from "@/lib/crm/contract";
import type { CrmConfig } from "@/lib/crm/types";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Reads the CRM settings on every request.
 *
 * - Off unless CRM_INTEGRATION_ENABLED is exactly "true".
 * - Test mode unless CRM_TEST_MODE is exactly "false", so a missing or
 *   mistyped value can never switch on live delivery.
 */
export function getCrmConfig(): CrmConfig {
  if (process.env.CRM_INTEGRATION_ENABLED?.trim() !== "true") {
    return { mode: "disabled" };
  }

  const mode = process.env.CRM_TEST_MODE?.trim() === "false" ? "live" : "test";
  const rawUrl = process.env.CRM_API_URL?.trim() ?? "";
  const apiKey = process.env.CRM_API_KEY?.trim() ?? "";

  if (mode === "test" && !rawUrl) {
    return { mode, transport: { kind: "simulated" } };
  }

  const url = parseUrl(rawUrl);
  const isLoopback = url !== null && LOOPBACK_HOSTS.has(url.hostname);

  if (mode === "test" && url && isLoopback) {
    return {
      mode,
      transport: {
        kind: "http",
        url: url.href,
        apiKey,
        contract: mockCrmContract,
      },
    };
  }

  const problems: string[] = [];
  if (!rawUrl) problems.push("CRM_API_URL is missing");
  else if (!url || url.protocol !== "https:" || url.username || url.password)
    problems.push("CRM_API_URL must be a plain https address");
  if (!apiKey) problems.push("CRM_API_KEY is missing");
  if (!officialCrmContract)
    problems.push("the official CRM API contract has not been added");

  if (problems.length > 0 || !url || !officialCrmContract) {
    return { mode: "misconfigured", problems };
  }

  return {
    mode,
    transport: {
      kind: "http",
      url: url.href,
      apiKey,
      contract: officialCrmContract,
    },
  };
}
