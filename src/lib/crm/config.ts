import "server-only";

import { mockCrmContract, officialCrmContract } from "@/lib/crm/contract";
import { officialQueueContract } from "@/lib/crm/queue/contract";
import type { CrmConfig } from "@/lib/crm/types";

const SECRET_PATTERN = /^[0-9a-f]{64}$/i;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Enquiries wait in a database until the CRM collects them. The test queue
 * runs anywhere except production, and the live queue only on production.
 * Problems name the setting only, never its value.
 */
function getQueueConfig(
  mode: "test" | "live",
  rawUrl: string,
  storeToken: string,
): CrmConfig {
  const encryptionKey = process.env.CRM_QUEUE_ENCRYPTION_KEY?.trim() ?? "";
  const apiKey = process.env.CRM_API_KEY?.trim() ?? "";
  const url = parseUrl(rawUrl);
  const isLoopback = url !== null && LOOPBACK_HOSTS.has(url.hostname);

  const problems: string[] = [];
  // Real visitors use the production website, so the test queue is kept off it,
  // and test deployments can never open the queue that holds real customers.
  const isProduction = process.env.VERCEL_ENV === "production";
  if (mode === "test" && isProduction)
    problems.push("the test queue is not allowed on the production website");
  if (mode === "live" && !isProduction)
    problems.push("the live queue is only allowed on the production website");
  if (process.env.CRM_API_URL?.trim())
    problems.push("CRM_API_URL must be empty when the queue is used");
  if (!url || (url.protocol !== "https:" && !isLoopback))
    problems.push("UPSTASH_REDIS_REST_URL must be an https address");
  if (!storeToken) problems.push("UPSTASH_REDIS_REST_TOKEN is missing");
  if (!SECRET_PATTERN.test(encryptionKey))
    problems.push("CRM_QUEUE_ENCRYPTION_KEY must be 64 hex characters");
  if (!SECRET_PATTERN.test(apiKey))
    problems.push("CRM_API_KEY must be 64 hex characters");
  else if (apiKey.toLowerCase() === encryptionKey.toLowerCase())
    problems.push("CRM_API_KEY and CRM_QUEUE_ENCRYPTION_KEY must differ");

  if (problems.length > 0 || !url) return { mode: "misconfigured", problems };

  return {
    mode,
    transport: {
      kind: "queue",
      acceptsRealEnquiries:
        mode === "live" && process.env.CRM_LIVE_ENQUIRIES?.trim() === "true",
      settings: {
        namespace: mode,
        storeUrl: url.origin,
        storeToken,
        encryptionKey,
        apiKey,
      },
      contract: officialQueueContract,
    },
  };
}

/**
 * Reads the CRM settings on every request.
 *
 * - Off unless CRM_INTEGRATION_ENABLED is exactly "true".
 * - Test mode unless CRM_TEST_MODE is exactly "false", so a missing or
 *   mistyped value can never switch on live delivery.
 * - The live queue stores dummy enquiries only, until CRM_LIVE_ENQUIRIES is
 *   exactly "true". That allows a safe check of the production settings.
 */
export function getCrmConfig(): CrmConfig {
  if (process.env.CRM_INTEGRATION_ENABLED?.trim() !== "true") {
    return { mode: "disabled" };
  }

  const mode = process.env.CRM_TEST_MODE?.trim() === "false" ? "live" : "test";
  const rawUrl = process.env.CRM_API_URL?.trim() ?? "";
  const apiKey = process.env.CRM_API_KEY?.trim() ?? "";

  const storeUrl = process.env.UPSTASH_REDIS_REST_URL?.trim() ?? "";
  const storeToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ?? "";
  if (storeUrl || storeToken) {
    return getQueueConfig(mode, storeUrl, storeToken);
  }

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
