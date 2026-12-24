import { z } from "zod";

const text = z.string().trim().min(1).max(200);
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const wholeAed = z.int().nonnegative();
const publicUrl = z.url({ protocol: /^https$/ });
const utcDate = z.iso.datetime();

const inventoryPropertySchema = z.object({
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
  areaSqFt: z.number().nonnegative(),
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
  updatedAt: utcDate,
});

const uniqueProperties = z
  .array(inventoryPropertySchema)
  .refine((list) => new Set(list.map(({ id }) => id)).size === list.length, {
    error: "duplicate id",
  })
  .refine(
    (list) => new Set(list.map((item) => item.slug)).size === list.length,
    { error: "duplicate slug" },
  );

const schemas = {
  properties: z.object({
    mode: z.literal("dummy-only"),
    complete: z.literal(true),
    asOf: utcDate,
    properties: uniqueProperties,
  }),
  changes: z.object({
    mode: z.literal("dummy-only"),
    asOf: utcDate,
    properties: uniqueProperties,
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

export type InventoryProperty = z.infer<typeof inventoryPropertySchema>;

/** The complete published list. Throws if it does not fit the website. */
export function parseSnapshot(body: unknown): InventoryProperty[] {
  return schemas.properties.parse(body).properties;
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
