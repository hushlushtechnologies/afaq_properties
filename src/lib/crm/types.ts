import type { BrochureFormValues } from "@/lib/conatctUs/brochure";
import type { ContactFormValues } from "@/lib/conatctUs/contact";
import type { EnquiryFormValues } from "@/lib/conatctUs/enquiry";

export type CrmFormType = "contact" | "enquiry" | "brochure";

/** What each form hands to the relay. Field names match the forms exactly. */
export type CrmFormSubmission =
  | { formType: "contact"; values: ContactFormValues }
  | {
      formType: "enquiry";
      values: EnquiryFormValues;
      /** The `?property=` slug, when the visitor came from a property card. */
      propertySlug?: string;
      /** True only if the visitor moved the budget slider. */
      budgetExplicit?: boolean;
    }
  | { formType: "brochure"; values: BrochureFormValues; propertyId: string };

/** The JSON body the browser sends to POST /api/crm/enquiry. */
export type CrmRelayRequest = CrmFormSubmission & {
  submissionId: string;
  sourcePage: string;
  /** Hidden anti-spam field. Always empty for real visitors. */
  honeypot?: string;
};

export interface CrmProperty {
  id: string;
  slug: string;
  name: string;
  emirate: string;
  community?: string;
  developer?: string;
  status?: string;
}

/** One normalized shape for all three forms, independent of any CRM's API. */
export interface CrmEnquiry {
  submissionId: string;
  submittedAt: string;
  formType: CrmFormType;
  sourcePage: string;
  customer: { fullName: string; email: string; phone: string };
  subject?: string;
  message?: string;
  requirements?: {
    interestedIn?: string;
    interestedEmirate?: string;
    propertyType?: string;
  };
  budget?: {
    min: number;
    max: number;
    currency: "AED";
    /** True when the visitor left the slider at its full range. */
    isFullRange: boolean;
    /** True only if the visitor moved the slider. */
    isExplicit: boolean;
  };
  property?: CrmProperty;
}

/**
 * Everything that depends on the external CRM's API. The official version goes
 * in contract.ts once the CRM team supplies it.
 */
export interface CrmContract {
  buildRequest(
    enquiry: CrmEnquiry,
    apiKey: string,
  ): { headers: Record<string, string>; body: string };
  /** Must return true only when the response proves the lead was stored. */
  isDelivered(status: number, body: unknown): boolean;
}

/** Server-only settings of the queue. All but the first two are secret. */
export interface CrmQueueSettings {
  /** Part of every database key, so the queues can never mix. */
  namespace: "test" | "production-test" | "live";
  storeUrl: string;
  storeToken: string;
  /** Encrypts enquiries before they are stored. Never shared with the CRM. */
  encryptionKey: string;
  /** The credential the CRM must present. It opens this queue only. */
  apiKey: string;
}

/**
 * The parts of /api/crm/pending and /api/crm/ack that the CRM team decides.
 * Implemented in queue/contract.ts.
 */
export interface CrmQueueContract {
  getCredential(request: Request): string | null;
  /** Returns null if the requested batch size is not allowed. */
  readLimit(request: Request): number | null;
  pendingReply(items: unknown[]): unknown;
  /** Returns null if the body does not have the agreed shape. */
  readAckIds(body: unknown): unknown[] | null;
  ackReply(
    acknowledged: string[],
    rejected: unknown[],
  ): { status: number; body: unknown };
}

export type CrmTransport =
  | { kind: "simulated" }
  | {
      kind: "queue";
      /** Every queue the CRM can open, each with its own credential. */
      queues: CrmQueueSettings[];
      /** Where each kind of enquiry is stored. Skipped if there is no queue. */
      dummyQueue?: CrmQueueSettings;
      realQueue?: CrmQueueSettings;
      contract: CrmQueueContract;
    }
  | { kind: "http"; url: string; apiKey: string; contract: CrmContract };

export type CrmConfig =
  | { mode: "disabled" }
  | { mode: "misconfigured"; problems: string[] }
  | { mode: "test" | "live"; transport: CrmTransport };

export type CrmDeliveryResult =
  | { outcome: "delivered"; simulated: boolean; httpStatus?: number }
  | {
      outcome: "failed";
      reason: "timeout" | "unreachable" | "rejected";
      httpStatus?: number;
    };

/** Reply from POST /api/crm/enquiry. Never contains submitted values. */
export type CrmRelayResponse =
  | {
      status:
        | "disabled"
        | "skipped"
        | "duplicate"
        | "simulated"
        | "queued"
        | "delivered";
    }
  | { status: "error"; code: CrmRelayErrorCode; fields?: string[] };

export type CrmRelayErrorCode =
  | "forbidden_origin"
  | "unsupported_media_type"
  | "payload_too_large"
  | "rate_limited"
  | "invalid_json"
  | "invalid_enquiry"
  | "not_configured"
  | "submission_conflict"
  | "queue_full"
  | "queue_unavailable"
  | "crm_unavailable"
  | "crm_timeout";

/** Error codes of /api/crm/pending and /api/crm/ack. */
export type CrmQueueErrorCode =
  | "not_found"
  | "unauthorized"
  | "rate_limited"
  | "not_configured"
  | "unsupported_media_type"
  | "payload_too_large"
  | "invalid_json"
  | "invalid_request"
  | "queue_unavailable";
