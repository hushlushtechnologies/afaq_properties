import "server-only";

import type { CrmContract } from "@/lib/crm/types";

/**
 * BLOCKED: waiting for the official CRM API contract.
 *
 * While this is null, no enquiry can be sent to an external CRM, whatever the
 * environment variables say. When the contract arrives, replace null with an
 * object that builds the CRM's documented request (field names, authentication
 * headers, idempotency key) and recognises its documented success response.
 */
export const officialCrmContract: CrmContract | null = null;

/** Used only with a mock CRM running on this computer. Not a real CRM's API. */
export const mockCrmContract: CrmContract = {
  buildRequest: (enquiry) => ({
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(enquiry),
  }),
  isDelivered: (status, body) =>
    status >= 200 &&
    status < 300 &&
    typeof body === "object" &&
    body !== null &&
    "mockAccepted" in body &&
    body.mockAccepted === true,
};
