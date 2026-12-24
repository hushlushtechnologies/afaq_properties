import { NextResponse } from "next/server";
import { deliverToCrm } from "@/lib/crm/client";
import { getCrmConfig } from "@/lib/crm/config";
import {
  claimSubmission,
  isDummyCustomer,
  isDummyEmail,
  isJson,
  isRateLimited,
  isSameOrigin,
  readLimitedBody,
  releaseSubmission,
} from "@/lib/crm/guards";
import { toCrmEnquiry } from "@/lib/crm/mapper";
import { toCanonicalJson } from "@/lib/crm/queue/canonical";
import { enqueue } from "@/lib/crm/queue/store";
import type {
  CrmEnquiry,
  CrmQueueSettings,
  CrmRelayErrorCode,
  CrmRelayResponse,
} from "@/lib/crm/types";
import {
  createRelayRequestSchema,
  getInvalidFields,
} from "@/lib/crm/validation";
import { getEnquiryProperties } from "@/lib/inventory/source";
import type { Property } from "@/types/property";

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

/** With a database: the CRM collects the enquiry later. */
async function addToQueue(
  enquiry: CrmEnquiry,
  queues: { dummyQueue?: CrmQueueSettings; realQueue?: CrmQueueSettings },
) {
  const { submissionId, formType, customer } = enquiry;
  const settings = isDummyCustomer(customer.fullName, customer.email)
    ? queues.dummyQueue
    : queues.realQueue;
  if (!settings) return reply({ status: "skipped" });

  const { namespace } = settings;
  const canonicalJson = toCanonicalJson(enquiry);
  if (canonicalJson === null) {
    // The email still arrives, but this lead will be missing from the CRM.
    console.error(
      "[crm] queue",
      JSON.stringify({ namespace, submissionId, formType, outcome: "invalid" }),
    );
    return fail("invalid_enquiry", 400);
  }

  const startedAt = Date.now();
  const outcome = await enqueue(settings, submissionId, canonicalJson).catch(
    () => "unavailable" as const,
  );
  const isStored = outcome === "queued" || outcome === "duplicate";
  const log = isStored ? console.info : console.error;
  log(
    "[crm] queue",
    JSON.stringify({
      namespace,
      submissionId,
      formType,
      outcome,
      durationMs: Date.now() - startedAt,
    }),
  );

  switch (outcome) {
    case "conflict":
      return fail("submission_conflict", 409);
    case "full":
      return fail("queue_full", 503);
    case "unavailable":
      return fail("queue_unavailable", 503);
    default:
      return reply({ status: outcome });
  }
}

/** False when the request names a property that is not in the list. */
function hasKnownProperty(json: unknown, known: Property[]): boolean {
  if (typeof json !== "object" || json === null) return true;
  const { propertyId, propertySlug } = json as Record<string, unknown>;
  return (
    (!propertyId || known.some(({ id }) => id === propertyId)) &&
    (!propertySlug || known.some(({ slug }) => slug === propertySlug))
  );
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

  const properties = await getEnquiryProperties((known) =>
    hasKnownProperty(json, known),
  );
  const parsed = createRelayRequestSchema(properties.known).safeParse(json);
  if (!parsed.success) {
    return fail("invalid_enquiry", 400, getInvalidFields(parsed.error));
  }

  const { submissionId, formType, honeypot, values } = parsed.data;
  if (honeypot) return reply({ status: "skipped" });
  if (config.mode === "test" && !isDummyEmail(values.email)) {
    return reply({ status: "skipped" });
  }
  if (config.transport.kind === "queue") {
    return addToQueue(toCrmEnquiry(parsed.data, properties), config.transport);
  }
  if (!claimSubmission(submissionId)) return reply({ status: "duplicate" });

  const startedAt = Date.now();
  const result = await deliverToCrm(
    toCrmEnquiry(parsed.data, properties),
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
