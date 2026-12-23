import "server-only";

import type {
  CrmDeliveryResult,
  CrmEnquiry,
  CrmTransport,
} from "@/lib/crm/types";

const CRM_TIMEOUT_MS = 8_000;

/**
 * Sends one enquiry to the CRM. Never throws.
 *
 * There are no automatic retries: until the CRM confirms it supports
 * idempotency, repeating a timed-out request could create a second lead.
 */
export async function deliverToCrm(
  enquiry: CrmEnquiry,
  transport: Exclude<CrmTransport, { kind: "queue" }>,
): Promise<CrmDeliveryResult> {
  if (transport.kind === "simulated") {
    return { outcome: "delivered", simulated: true };
  }

  try {
    const { headers, body } = transport.contract.buildRequest(
      enquiry,
      transport.apiKey,
    );
    const response = await fetch(transport.url, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
      // Personal data must only ever reach the configured address.
      redirect: "error",
      signal: AbortSignal.timeout(CRM_TIMEOUT_MS),
    });
    const text = await response.text();

    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Not JSON, for example a sign-in page. The contract decides below.
    }

    return transport.contract.isDelivered(response.status, parsed)
      ? { outcome: "delivered", simulated: false, httpStatus: response.status }
      : { outcome: "failed", reason: "rejected", httpStatus: response.status };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { outcome: "failed", reason: timedOut ? "timeout" : "unreachable" };
  }
}
