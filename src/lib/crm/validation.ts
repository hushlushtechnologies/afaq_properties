import "server-only";

import { z } from "zod";
import { brochureFormSchema } from "@/lib/conatctUs/brochure";
import { contactFormSchema } from "@/lib/conatctUs/contact";
import { enquiryFormSchema } from "@/lib/conatctUs/enquiry";
import { getCategoryOptions, getStatusOptions } from "@/lib/properties";
import emiratesData from "@/data/hero/emirates.json";
import type { Property } from "@/types/property";

const NAME_MAX = 200;
const EMAIL_MAX = 254;
const BUDGET_MAX = 10_000_000_000;

/** Accepts only the values the form's dropdown offers, or empty. */
function optionFrom(values: string[]) {
  const allowed = new Set(["", ...values]);
  return z
    .string()
    .refine((value) => allowed.has(value))
    .optional();
}

const budgetAmount = z.number().int().min(0).max(BUDGET_MAX);

// The forms' own schemas stay the source of truth. The server adds upper
// limits and rejects unknown fields, because anyone can call the endpoint.
const contactValues = contactFormSchema
  .extend({
    fullName: contactFormSchema.shape.fullName.max(NAME_MAX),
    email: contactFormSchema.shape.email.max(EMAIL_MAX),
  })
  .strict();

const brochureValues = brochureFormSchema
  .extend({
    fullName: brochureFormSchema.shape.fullName.max(NAME_MAX),
    email: brochureFormSchema.shape.email.max(EMAIL_MAX),
  })
  .strict();

const createEnquiryValues = (properties: Property[]) =>
  enquiryFormSchema
    .extend({
      fullName: enquiryFormSchema.shape.fullName.max(NAME_MAX),
      email: enquiryFormSchema.shape.email.max(EMAIL_MAX),
      interestedIn: optionFrom([
        ...getStatusOptions(properties).map((option) => option.value),
        "others",
      ]),
      interestedEmirate: optionFrom(
        emiratesData.map((emirate) => emirate.slug),
      ),
      propertyType: optionFrom(
        getCategoryOptions(properties).map((option) => option.value),
      ),
      budgetMin: budgetAmount,
      budgetMax: budgetAmount,
    })
    .strict()
    .refine((values) => values.budgetMin <= values.budgetMax, {
      path: ["budgetMin"],
    });

const envelope = {
  submissionId: z.uuid(),
  // A path only: query strings could carry personal data.
  sourcePage: z
    .string()
    .max(200)
    .regex(/^\/[^?#\s]*$/),
  honeypot: z.string().max(500).optional(),
};

/** The three forms' requests. Any property must be one of those given. */
export const createRelayRequestSchema = (properties: Property[]) =>
  z.discriminatedUnion("formType", [
    z.strictObject({
      ...envelope,
      formType: z.literal("contact"),
      values: contactValues,
    }),
    z.strictObject({
      ...envelope,
      formType: z.literal("enquiry"),
      values: createEnquiryValues(properties),
      propertySlug: z.string().max(100).optional(),
      budgetExplicit: z.boolean().optional(),
    }),
    z.strictObject({
      ...envelope,
      formType: z.literal("brochure"),
      values: brochureValues,
      propertyId: z
        .string()
        .refine((id) => properties.some((property) => property.id === id)),
    }),
  ]);

/** Field paths only, so a reply or log never repeats what was submitted. */
export function getInvalidFields(error: z.ZodError): string[] {
  return Array.from(
    new Set(error.issues.map((issue) => issue.path.join(".") || "body")),
  );
}
