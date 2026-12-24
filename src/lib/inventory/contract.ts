import { z } from "zod";

const text = z.string().trim().min(1).max(200);
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const wholeAed = z.int().nonnegative();
const publicUrl = z.url({ protocol: /^https$/ });
const utcDate = z.iso.datetime();

const publishedPropertySchema = z.object({
  id: text,
  slug,
  name: text,
  publishStatus: z.literal("published"),
  featured: z.boolean(),
  displayOrder: z.int(),
  featuredImage: publicUrl.nullable(),
  propertyImage: publicUrl.nullable(),
  gallery: z.array(publicUrl),
  brochurePdf: publicUrl.nullish(),
  emirate: z.enum([
    "dubai",
    "abu-dhabi",
    "sharjah",
    "ras-al-khaimah",
    "ajman",
    "fujairah",
    "umm-al-quwain",
  ]),
  community: slug,
  bookingStatus: z.enum(["booking-open", "eoi-open", "none"]).nullish(),
  status: z.enum(["off-plan", "completed", "rental"]),
  category: z.enum(["apartment", "villa", "penthouse", "townhouse", "duplex"]),
  developer: slug,
  startingPrice: wholeAed,
  // Null when the CRM does not know the size.
  areaSqFt: z.number().nonnegative().nullable(),
  // Every unit type in use on the website today.
  availableUnits: z.array(
    z.object({
      type: z.enum([
        "studio",
        "1-bedroom",
        "2-bedroom",
        "3-bedroom",
        "4-bedroom",
        "5-bedroom",
        "6-bedroom",
        "penthouse",
        "office",
        "commercial-units",
        "ground-floor",
      ]),
      startingPrice: wholeAed.nullish(),
    }),
  ),
  communityName: text.nullish(),
  developerName: text.nullish(),
  updatedAt: utcDate,
});

const draftPropertySchema = publishedPropertySchema.extend({
  publishStatus: z.literal("draft"),
});

const hasNoRepeats = (values: string[]) =>
  new Set(values).size === values.length;

function uniqueList<T extends z.ZodType<{ id: string; slug: string }>>(
  item: T,
) {
  return z
    .array(item)
    .refine((list) => hasNoRepeats(list.map(({ id }) => id)), {
      error: "duplicate id",
    })
    .refine((list) => hasNoRepeats(list.map(({ slug }) => slug)), {
      error: "duplicate slug",
    });
}

const schemas = {
  // The mode keeps dummy properties off the live website. An empty list is far
  // more likely a mistake than the truth, so it is refused too.
  live: z.object({
    mode: z.literal("production"),
    complete: z.literal(true),
    asOf: utcDate,
    properties: uniqueList(publishedPropertySchema).refine(
      (list) => list.length > 0,
      { error: "no properties" },
    ),
  }),
  properties: z.object({
    mode: z.literal("dummy-only"),
    complete: z.literal(true),
    asOf: utcDate,
    properties: uniqueList(publishedPropertySchema),
  }),
  // The CRM has not documented the other fields of this reply.
  drafts: z.object({
    complete: z.literal(true),
    properties: uniqueList(draftPropertySchema),
  }),
  changes: z.object({
    mode: z.literal("dummy-only"),
    asOf: utcDate,
    properties: uniqueList(publishedPropertySchema),
    removed: z.array(
      z.object({
        id: text,
        slug,
        publishStatus: z.literal("draft"),
        updatedAt: utcDate,
      }),
    ),
  }),
};

export type InventoryEndpoint = keyof typeof schemas;

export type InventoryProperty = z.infer<
  typeof publishedPropertySchema | typeof draftPropertySchema
>;

/** The complete list. Throws if it does not fit the website. */
export function parseSnapshot(
  endpoint: Exclude<InventoryEndpoint, "changes">,
  body: unknown,
): InventoryProperty[] {
  return schemas[endpoint].parse(body).properties;
}

/** Where a v2 reply differs from what the website needs. Empty when it fits. */
export function findFormatProblems(
  endpoint: InventoryEndpoint,
  body: unknown,
): string[] {
  const result = schemas[endpoint].safeParse(body);
  if (result.success) return [];
  return result.error.issues
    .slice(0, 50)
    .map(({ path, message }) => `${path.join(".")}: ${message}`);
}
