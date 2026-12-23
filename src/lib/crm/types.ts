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

export type CrmTransport =
  | { kind: "simulated" }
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
  | { status: "disabled" | "skipped" | "duplicate" | "simulated" | "delivered" }
  | { status: "error"; code: CrmRelayErrorCode; fields?: string[] };

export type CrmRelayErrorCode =
  | "forbidden_origin"
  | "unsupported_media_type"
  | "payload_too_large"
  | "rate_limited"
  | "invalid_json"
  | "invalid_enquiry"
  | "not_configured"
  | "crm_unavailable"
  | "crm_timeout";
