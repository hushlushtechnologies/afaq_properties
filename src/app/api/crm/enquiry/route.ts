import { NextResponse } from "next/server";
import { deliverToCrm } from "@/lib/crm/client";
import { getCrmConfig } from "@/lib/crm/config";
import {
  claimSubmission,
  isDummyEmail,
  isJson,
  isRateLimited,
  isSameOrigin,
  readLimitedBody,
  releaseSubmission,
} from "@/lib/crm/guards";
import { toCrmEnquiry } from "@/lib/crm/mapper";
import type { CrmRelayErrorCode, CrmRelayResponse } from "@/lib/crm/types";
import { crmRelayRequestSchema, getInvalidFields } from "@/lib/crm/validation";

export const maxDuration = 15;

function reply(body: CrmRelayResponse, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function fail(code: CrmRelayErrorCode, status: number, fields?: string[]) {
  return reply({ status: "error", code, fields }, status);
}

/**
 * Relays an enquiry from any of the three forms to the CRM.
 *
 * The forms do not wait for this route or show its result: EmailJS delivery is
 * separate and decides what the visitor sees.
 */
export async function POST(request: Request) {
  const config = getCrmConfig();
  // Switched off: stop before reading anything the visitor submitted.
  if (config.mode === "disabled") return reply({ status: "disabled" });

  if (!isSameOrigin(request)) return fail("forbidden_origin", 403);
  if (!isJson(request)) return fail("unsupported_media_type", 415);
  if (isRateLimited(request)) return fail("rate_limited", 429);

  if (config.mode === "misconfigured") {
    console.error("[crm] not configured:", config.problems.join("; "));
    return fail("not_configured", 503);
  }

  const text = await readLimitedBody(request);
  if (text === null) return fail("payload_too_large", 413);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail("invalid_json", 400);
  }

  const parsed = crmRelayRequestSchema.safeParse(json);
  if (!parsed.success) {
    return fail("invalid_enquiry", 400, getInvalidFields(parsed.error));
  }

  const { submissionId, formType, honeypot, values } = parsed.data;
  if (honeypot) return reply({ status: "skipped" });
  if (config.mode === "test" && !isDummyEmail(values.email)) {
    return reply({ status: "skipped" });
  }
  if (!claimSubmission(submissionId)) return reply({ status: "duplicate" });

  const startedAt = Date.now();
  const result = await deliverToCrm(
    toCrmEnquiry(parsed.data),
    config.transport,
  );

  // Never log names, contact details, messages, the CRM address or the key.
  const log = result.outcome === "delivered" ? console.info : console.error;
  log(
    "[crm]",
    JSON.stringify({
      submissionId,
      formType,
      mode: config.mode,
      ...result,
      durationMs: Date.now() - startedAt,
    }),
  );

  if (result.outcome === "delivered") {
    return reply({ status: result.simulated ? "simulated" : "delivered" });
  }
  releaseSubmission(submissionId);
  return result.reason === "timeout"
    ? fail("crm_timeout", 504)
    : fail("crm_unavailable", 502);
}
