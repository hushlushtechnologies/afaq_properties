import "server-only";

import { z } from "zod";
import type { CrmEnquiry } from "@/lib/crm/types";

const CANONICAL_MAX_BYTES = 12_000;

const optionalText = (max: number) => z.string().max(max).optional();
const budget = z.number().int().min(0).max(1_000_000_000);

const common = {
  schemaVersion: z.literal(2),
  submissionId: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
  name: z.string().min(1).max(180),
  email: z.email().max(180),
  phone: z.string().refine((phone) => {
    const digits = phone.replace(/\D/g, "").length;
    return digits >= 7 && digits <= 15;
  }),
};

const propertyId = z.string().min(1).max(128);
const propertyName = z.string().min(1).max(180);

/** The CRM team's "Canonical CRM v2 payload", dated 23 December 2026. */
const canonicalSchema = z.discriminatedUnion("formType", [
  z.strictObject({
    ...common,
    formType: z.literal("contact"),
    subject: optionalText(100),
    message: optionalText(1000),
  }),
  z
    .strictObject({
      ...common,
      formType: z.literal("property"),
      interestedIn: z
        .enum(["off-plan", "others", "completed", "rental"])
        .optional(),
      interestedEmirate: z
        .enum([
          "dubai",
          "abu-dhabi",
          "sharjah",
          "ajman",
          "umm-al-quwain",
          "ras-al-khaimah",
          "fujairah",
        ])
        .optional(),
      propertyType: z
        .enum(["apartment", "villa", "penthouse", "townhouse", "duplex"])
        .optional(),
      budgetMin: budget,
      budgetMax: budget,
      budgetExplicit: z.boolean(),
      message: optionalText(500),
      propertyId: propertyId.optional(),
      propertyName: propertyName.optional(),
      propertySlug: z
        .string()
        .max(180)
        .regex(/^[\w-]+$/)
        .optional(),
    })
    .refine((value) => value.budgetMin <= value.budgetMax, {
      path: ["budgetMin"],
    }),
  z.strictObject({
    ...common,
    formType: z.literal("brochure"),
    propertyId,
    propertyName,
    community: optionalText(180),
    developer: optionalText(180),
    propertyStatus: optionalText(100),
  }),
]);

export type CanonicalSubmission = z.infer<typeof canonicalSchema>;

function flatten(enquiry: CrmEnquiry) {
  const { customer, property, requirements } = enquiry;
  const base = {
    schemaVersion: 2,
    submissionId: enquiry.submissionId,
    name: customer.fullName,
    email: customer.email,
    phone: customer.phone,
  };

  switch (enquiry.formType) {
    case "contact":
      return {
        ...base,
        formType: "contact",
        subject: enquiry.subject,
        message: enquiry.message,
      };
    case "enquiry":
      return {
        ...base,
        formType: "property",
        ...requirements,
        budgetMin: enquiry.budget?.min,
        budgetMax: enquiry.budget?.max,
        budgetExplicit: enquiry.budget?.isExplicit,
        message: enquiry.message,
        propertyId: property?.id,
        propertyName: property?.name,
        propertySlug: property?.slug,
      };
    case "brochure":
      return {
        ...base,
        formType: "brochure",
        propertyId: property?.id,
        propertyName: property?.name,
        community: property?.community,
        developer: property?.developer,
        propertyStatus: property?.status,
      };
  }
}

/**
 * Converts our normalized enquiry into the CRM's flat format, as JSON text.
 * Returns null if the CRM would refuse it. Empty optional fields are left out.
 */
export function toCanonicalJson(enquiry: CrmEnquiry): string | null {
  const parsed = canonicalSchema.safeParse(flatten(enquiry));
  if (!parsed.success) return null;
  const json = JSON.stringify(parsed.data);
  return Buffer.byteLength(json) <= CANONICAL_MAX_BYTES ? json : null;
}
