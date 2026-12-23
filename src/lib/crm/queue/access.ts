import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getCrmConfig } from "@/lib/crm/config";
import { isRateLimited } from "@/lib/crm/guards";
import type {
  CrmQueueContract,
  CrmQueueErrorCode,
  CrmQueueSettings,
} from "@/lib/crm/types";

const RATE_LIMIT = 120;

export function reply(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function fail(code: CrmQueueErrorCode, status: number) {
  return reply({ status: "error", code }, status);
}

/** Takes the same time whether or not the values match. */
function isSameSecret(given: string, expected: string): boolean {
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(given), hash(expected));
}

/**
 * Shared checks for /api/crm/pending and /api/crm/ack. Returns a refusal, or
 * the queue settings once the caller has proved it is the CRM.
 */
export function openQueue(
  request: Request,
):
  | { refusal: NextResponse }
  | { settings: CrmQueueSettings; contract: CrmQueueContract } {
  const config = getCrmConfig();
  if (config.mode === "disabled") return { refusal: fail("not_found", 404) };
  if (isRateLimited(request, "queue", RATE_LIMIT)) {
    return { refusal: fail("rate_limited", 429) };
  }
  if (config.mode === "misconfigured") {
    console.error("[crm] not configured:", config.problems.join("; "));
    return { refusal: fail("not_configured", 503) };
  }
  if (config.transport.kind !== "queue") {
    return { refusal: fail("not_found", 404) };
  }

  const { queues, contract } = config.transport;

  // The credential decides which queue opens. There is no other way to choose.
  const credential = contract.getCredential(request);
  const settings =
    credential &&
    queues.find((queue) => isSameSecret(credential, queue.apiKey));
  if (!settings) return { refusal: fail("unauthorized", 401) };
  return { settings, contract };
}
