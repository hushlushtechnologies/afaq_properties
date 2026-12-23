# CRM Integration Handover: Website Enquiry Forms

**Website:** Afaq Al Manzil Properties, https://www.afaqalmanzilproperties.com
**Prepared for:** External CRM development team
**Prepared on:** 23 December 2026
**Code version:** branch `feature/crm-relay`, based on `main` commit `25aa21e`

This document describes the three lead forms and the server relay that will send them to the CRM. The relay is built and tested against a local mock, but it is **switched off** and cannot contact an outside CRM until the official API contract is added ([section 13](#13-information-needed-from-the-crm-team)). Environment variables are listed by name only, and all customer details in the examples are dummy data.

## Contents

1. [Overview](#1-overview)
2. [Form 1: Contact form](#2-form-1-contact-form)
3. [Form 2: Property enquiry form](#3-form-2-property-enquiry-form)
4. [Form 3: Brochure request form](#4-form-3-brochure-request-form)
5. [Project and property data](#5-project-and-property-data)
6. [Budget fields and dropdown options](#6-budget-fields-and-dropdown-options)
7. [TypeScript types and validation schemas](#7-typescript-types-and-validation-schemas)
8. [Submission handlers](#8-submission-handlers)
9. [EmailJS integration and parameter mapping](#9-emailjs-integration-and-parameter-mapping)
10. [Example JSON payloads](#10-example-json-payloads)
11. [Website relay](#11-website-relay)
12. [Status and test results](#12-status-and-test-results)
13. [Information needed from the CRM team](#13-information-needed-from-the-crm-team)
14. [Missing and inconsistent fields](#14-missing-and-inconsistent-fields)

---

## 1. Overview

| | Form 1: Contact | Form 2: Property enquiry | Form 3: Brochure request |
|---|---|---|---|
| **Route** | `/contact-us` | `/enquiry` (optional `?property=<slug>`) | No route of its own; a pop-up on any page with property cards |
| **Full URL** | https://www.afaqalmanzilproperties.com/contact-us | https://www.afaqalmanzilproperties.com/enquiry | Opened from `/` and `/properties` |
| **Component** | `ContactForm` | `EnquiryForm` | `BrochureDownloadModal` |
| **Component file** | `src/components/contactUs/form/ContactForm.tsx` | `src/components/enquiry/EnquiryForm.tsx` | `src/components/enquiry/brochure/BrochureDownloadModal.tsx` |
| **Schema file** | `src/lib/conatctUs/contact.ts` | `src/lib/conatctUs/enquiry.ts` | `src/lib/conatctUs/brochure.ts` |
| **Send function** | `sendContactEmail` | `sendEnquiryEmail` | `sendBrochureEmail` |
| **Customer fields** | 5 | 9 | 3 |
| **Property data** | None | Linked property, when opened from a property card | Property ID, name and more, sent as separate values |
| **Budget** | None | `budgetMin`, `budgetMax` | None |

The folder name `conatctUs` is misspelled in the repository. Use it exactly as written.

**Technology:** Next.js 16.2.12 (App Router), React 19.2.4, TypeScript 5, `react-hook-form` 7.83.0, `zod` 4.4.3, `@emailjs/browser` 4.4.1.

After validation in the browser, each form sends its email through EmailJS. It also sends a copy to the website's own relay ([section 11](#11-website-relay)). The website has no database, so **it does not store leads**; today they exist only as emails.

The only other `<form>` in the code is the property search box in `src/components/properties/grid/PropertyListing.tsx`. It collects no customer details. The site also has WhatsApp and `mailto:` links, which bypass all three forms.

---

## 2. Form 1: Contact form

| Item | Value |
|---|---|
| Page file | `src/app/contact-us/page.tsx` |
| Component chain | `ContactFormSection` (`src/components/contactUs/form/ContactFormSection.tsx`) → `ContactForm` |
| Submit button | "Send Message" ("Sending..." while loading) |

| Field name | Label | Data type | Input | Required | Default | Rules |
|---|---|---|---|---|---|---|
| `fullName` | Full Name | `string` | text | Yes | `""` | Trimmed, min 2 characters |
| `email` | Email Address | `string` | `email` | Yes | `""` | Trimmed, valid email |
| `phone` | Phone Number (+971) | `string` | `tel` | Yes | `""` | Trimmed, 7–20 characters |
| `subject` | Subject | `string` (optional) | text | No | `""` | Trimmed, max 100 characters |
| `message` | Message | `string` (optional) | textarea | No | `""` | Trimmed, max 1000 characters |

This form has no property, budget or dropdown fields.

---

## 3. Form 2: Property enquiry form

| Item | Value |
|---|---|
| Page file | `src/app/enquiry/page.tsx` |
| Component chain | `EnquirySection` (`src/components/enquiry/EnquirySection.tsx`) → `EnquiryForm` |
| Submit button | "Send Enquiry" ("Sending Enquiry..." while loading) |

| Field name | Label | Data type | Input | Required | Default | Rules |
|---|---|---|---|---|---|---|
| `fullName` | Full Name | `string` | text | Yes | `""` | Trimmed, min 2 characters |
| `email` | Email Address | `string` | `email` | Yes | `""` | Trimmed, valid email |
| `phone` | Phone Number / WhatsApp | `string` | `tel` | Yes | `""` | Trimmed, 7–20 characters |
| `interestedIn` | Interested In | `string` (optional) | dropdown | No | `""` | Any string accepted |
| `interestedEmirate` | Interested Emirate | `string` (optional) | dropdown | No | `""` | Any string accepted |
| `propertyType` | Property Type | `string` (optional) | dropdown | No | `""` | Any string accepted |
| `budgetMin` | Budget (one slider for both) | `number` | range slider | Always has a value | `590000`* | Number |
| `budgetMax` | Budget (one slider for both) | `number` | range slider | Always has a value | `11540000`* | Number |
| `message` | Tell Us More | `string` (optional) | textarea | No | `""`, or pre-filled (below) | Trimmed, max 500 characters |

\* Calculated from the property list, so these change when prices change. See [section 6](#6-budget-fields-and-dropdown-options).

**Where visitors come from**

- "Enquiry Now" on a property card links to `/enquiry?property=<slug>`.
- The header button "Enquire Now", the footer and several page banners link to `/enquiry` with no property.

**Pre-fill:** when `?property=` matches a published property, `message` is set to `I'm interested in <property name>.` The visitor can edit or delete that text. The EmailJS email does not include the slug or property ID, but the relay does receive the slug.

---

## 4. Form 3: Brochure request form

| Item | Value |
|---|---|
| Mounted in | `src/app/layout.tsx`, through `BrochureModalProvider` (`src/context/BrochureModal.tsx`) |
| Opened by | The "Get Brochure" button, which calls `openBrochureModal(toBrochureProperty(property))` |
| Button locations | `src/components/home/featuredproperties/PropertyCard.tsx` and `src/components/properties/grid/PropertyListCard.tsx` |
| Live pages with the button | `/` (featured properties) and `/properties` |
| Submit button | "Download Brochure" ("Preparing Brochure..." while loading) |

The hidden pages `/off-plan`, `/ready` and `/rental` import the same property listing, but currently return 404.

**Fields the visitor fills in**

| Field name | DOM `id` | Label | Data type | Input | Required | Default | Rules |
|---|---|---|---|---|---|---|---|
| `fullName` | `brochureFullName` | Full Name | `string` | text | Yes | `""` | Trimmed, min 2 characters |
| `email` | `brochureEmail` | Email Address | `string` | `email` | Yes | `""` | Trimmed, valid email |
| `phone` | `brochurePhone` | Phone Number | `string` | `tel` | Yes | `""` | Trimmed, 7–20 characters |

**Property data attached automatically** (type `BrochureProperty`; the visitor does not type it)

| Field name | Data type | Required in type | Source in `Property` | Example |
|---|---|---|---|---|
| `propertyId` | `string` | Yes | `id` | `"1"` |
| `propertyName` | `string` | Yes | `name` | `"Sobha Central"` |
| `brochureUrl` | `string` | No | `brochurePdf` | `"/assets/properties/central/central.pdf"` |
| `community` | `string` | No | `community`, converted to its display name | `"Sheikh Zayed Road"` |
| `developer` | `string` | No | `developer`, converted to its display name | `"Sobha Realty"` |
| `propertyStatus` | `string` | No | `status`, converted to its display name | `"Off Plan"` |

After a successful send, the browser downloads the PDF if `brochureUrl` exists. If not, the visitor is told the team will email it.

---

## 5. Project and property data

Property data is a static file in the repository, `src/data/hero/properties.json`. There is no CMS or property API. In this code, "project" and "property" are the same thing: there is no separate `projectId` or `projectName` field.

**How each form carries the property**

| Form | Property ID | Property name | Other property data |
|---|---|---|---|
| Contact | No | No | No |
| Property enquiry | Relay only | Relay; in the email, only inside `message` | Relay only |
| Brochure request | `propertyId` | `propertyName` | `community`, `developer`, `propertyStatus`, brochure availability |

**Property reference list** (22 published properties). `id` and `slug` are both unique, and `id` is a string. "Starting price" is `startingPrice` in AED.

| `id` | `name` | `slug` | `emirate` | `community` | `developer` | `category` | `status` | Starting price | Brochure |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Sobha Central | `sobha-central` | `dubai` | `sheikh-zayed-road` | `sobha-realty` | `apartment` | `off-plan` | 1,578,484 | Yes |
| 2 | Binghatti Luxuria | `binghatti-luxuria` | `dubai` | `jumaeirah-village-circle` | `binghatti` | `apartment` | `off-plan` | 767,000 | Yes |
| 3 | Sobha Seahaven | `sobha-seahaven` | `dubai` | `dubai-harbour` | `sobha-realty` | `apartment` | `off-plan` | 5,000,936 | Yes |
| 4 | Sobha Siniya Island | `sobha-siniya-island` | `umm-al-quwain` | `umm-al-quwain` | `sobha-realty` | `villa` | `off-plan` | 11,532,928 | Yes |
| 5 | Vision Iconic | `vision-iconic` | `dubai` | `meydan` | `binghatti` | `villa` | `off-plan` | 8,800,000 | Yes |
| 6 | Starfall | `starfall` | `dubai` | `al-jadaf` | `binghatti` | `apartment` | `off-plan` | 770,000 | Yes |
| 7 | Tilal Binghatti | `tilal-binghatti` | `dubai` | `academic-city` | `binghatti` | `villa` | `off-plan` | 4,260,000 | Yes |
| 8 | Chelsea Residences | `chelsea-residences` | `dubai` | `maritime-city` | `damac` | `apartment` | `off-plan` | 4,392,000 | Yes |
| 9 | DAMAC Riverside | `damac-riverside` | `dubai` | `dip-2` | `binghatti` | `villa` | `off-plan` | 4,401,844 | Yes |
| 10 | Celesto 4 | `celesto-4` | `dubai` | `dlrc` | `tarrad` | `apartment` | `off-plan` | 598,000 | Yes |
| 11 | Greenfield 2 | `greenfield-2` | `dubai` | `warsan` | `samana` | `apartment` | `off-plan` | 1,299,000 | Yes |
| 12 | Portside | `portside` | `dubai` | `jebel-ali` | `samana` | `apartment` | `off-plan` | 1,269,529 | Yes |
| 13 | Izel by Zoya | `izel-by-zoya` | `dubai` | `dlrc` | `zoya` | `apartment` | `off-plan` | 690,000 | Yes |
| 14 | Mirari Lagoon | `mirari-lagoon` | `dubai` | `dubai-industrial-city` | `zoya` | `apartment` | `off-plan` | 947,000 | Yes |
| 15 | Azure by Lapis | `azure-by-lapis` | `ras-al-khaimah` | `ras-al-khaimah` | `azure` | `apartment` | `off-plan` | 690,000 | Yes |
| 16 | Ayami Residence | `ayami-residence` | `dubai` | `warsan` | `ayat` | `apartment` | `off-plan` | 943,544 | Yes |
| 17 | Reef 995 | `reef-995` | `dubai` | `dubailand` | `reef` | `apartment` | `off-plan` | 661,000 | Yes |
| 18 | Raw Disytrict 2 | `raw-district-2` | `dubai` | `sheikh-zayed-road` | `imtial-developers` | `apartment` | `off-plan` | 716,000 | No |
| 19 | Lunara Tower | `lunara-tower` | `dubai` | `majan` | `tarrad-properties` | `apartment` | `off-plan` | 850,000 | No |
| 20 | kore by Imtiaz | `kore-imtiaz` | `dubai` | `wadi-al-safa` | `imtial-developers` | `apartment` | `off-plan` | 850,000 | No |
| 21 | Shahrukhz Residences | `shahrukhz-residences` | `dubai` | `sheikh-zayed-road` | `danube` | `apartment` | `off-plan` | 1,650,000 | Yes |
| 22 | Sorrento Residence | `sorrento-residences` | `dubai` | `sheikh-zayed-road` | `danube` | `apartment` | `off-plan` | 680,000 | Yes |

Names and slugs are shown exactly as stored, including spelling mistakes (see [section 14](#14-missing-and-inconsistent-fields)).

---

## 6. Budget fields and dropdown options

### Budget (Property enquiry form only)

Budget is a two-handle slider, not a dropdown. There are no preset budget ranges.

| Setting | Value |
|---|---|
| Fields | `budgetMin`, `budgetMax` |
| Type | `number`, whole AED, no currency symbol |
| Current range | `590000` to `11540000` |
| Step | `10000` |
| Range source | `getPriceBounds()` in `src/lib/properties.ts`: lowest `startingPrice` rounded down and highest rounded up to the nearest 10,000 |
| Minimum gap | The slider keeps the handles at least 10,000 apart; the schema does not check this |

### Dropdowns (Property enquiry form only)

The form value is the **value** column, not the label. Each dropdown can also be left at its placeholder, which gives `""`.

| Field | Placeholder (`""`) | Value | Label |
|---|---|---|---|
| `interestedIn` | Any Property Status | `off-plan` | Off Plan |
| | | `others` | Others |
| `interestedEmirate` | Any Emirate | `dubai` | Dubai |
| | | `abu-dhabi` | Abu Dhabi |
| | | `sharjah` | Sharjah |
| | | `ras-al-khaimah` | Ras Al Khaimah |
| | | `ajman` | Ajman |
| | | `fujairah` | Fujairah |
| | | `umm-al-quwain` | Umm Al Quwain |
| `propertyType` | Any Property Type | `apartment` | Apartments |
| | | `villa` | Villas |

`interestedIn` and `propertyType` are built from the published properties, so more options can appear when the list changes. The CRM should accept all of these:

| Field | Values the code supports but does not show today |
|---|---|
| `interestedIn` | `completed` (Ready Properties), `rental` (Rental) |
| `propertyType` | `penthouse` (Penthouses), `townhouse` (Townhouses), `duplex` (Duplexes) |

---

## 7. TypeScript types and validation schemas

The form value types are generated from the zod schemas with `z.infer`.

**Contact form:** `src/lib/conatctUs/contact.ts`

```ts
import { z } from "zod";

export const contactFormSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name"),
  email: z
    .string()
    .trim()
    .min(1, "Please enter your email address")
    .email("Please enter a valid email address"),
  phone: z
    .string()
    .trim()
    .min(7, "Please enter a valid phone number")
    .max(20, "Please enter a valid phone number"),
  subject: z
    .string()
    .trim()
    .max(100, "Subject must be under 100 characters")
    .optional()
    .or(z.literal("")),
  message: z
    .string()
    .trim()
    .max(1000, "Message must be under 1000 characters")
    .optional()
    .or(z.literal("")),
});

export type ContactFormValues = z.infer<typeof contactFormSchema>;
```

**Property enquiry form:** `src/lib/conatctUs/enquiry.ts`

```ts
import { z } from "zod";

export const enquiryFormSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name"),
  email: z
    .string()
    .trim()
    .min(1, "Please enter your email address")
    .email("Please enter a valid email address"),
  phone: z
    .string()
    .trim()
    .min(7, "Please enter a valid phone number")
    .max(20, "Please enter a valid phone number"),
  interestedIn: z.string().optional().or(z.literal("")),
  interestedEmirate: z.string().optional().or(z.literal("")),
  propertyType: z.string().optional().or(z.literal("")),
  budgetMin: z.number(),
  budgetMax: z.number(),
  message: z
    .string()
    .trim()
    .max(500, "Message must be under 500 characters")
    .optional()
    .or(z.literal("")),
});

export type EnquiryFormValues = z.infer<typeof enquiryFormSchema>;
```

**Brochure request form:** `src/lib/conatctUs/brochure.ts`

```ts
import { z } from "zod";

export const brochureFormSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name."),
  email: z
    .string()
    .trim()
    .min(1, "Please enter your email address.")
    .email("Please enter a valid email address."),
  phone: z
    .string()
    .trim()
    .min(7, "Please enter your phone number.")
    .max(20, "Please enter a valid phone number."),
});

export type BrochureFormValues = z.infer<typeof brochureFormSchema>;
```

**Property data attached to brochure requests:** `src/types/brochure.ts`

```ts
export interface BrochureProperty {
  propertyId: string;
  propertyName: string;
  brochureUrl?: string;
  community?: string;
  developer?: string;
  propertyStatus?: string;
}
```

**Property record:** `src/types/property.ts`

```ts
export type PropertyStatus = "off-plan" | "completed" | "rental";
export type PropertyCategory =
  | "apartment"
  | "villa"
  | "penthouse"
  | "townhouse"
  | "duplex";
export type Emirate =
  | "dubai"
  | "abu-dhabi"
  | "sharjah"
  | "ras-al-khaimah"
  | "ajman"
  | "fujairah"
  | "umm-al-quwain";

export interface AvailableUnit {
  type:
    | "studio"
    | "1-bedroom"
    | "2-bedroom"
    | "3-bedroom"
    | "4-bedroom"
    | "penthouse";
  startingPrice?: number;
}
export type BookingStatus = "booking-open" | "eoi-open" | "none";

export interface SEO {
  title?: string;
  description?: string;
  ogImage?: string;
}

export interface Property {
  id: string;
  name: string;
  slug: string;
  publishStatus: "draft" | "published";
  featured: boolean;
  displayOrder: number;

  featuredImage: string; // used only in the homepage Featured Properties section
  propertyImage: string; // used on listing cards (Off-Plan / Secondary / Properties pages)
  gallery: string[];
  brochurePdf?: string;

  emirate: Emirate;
  community: string; // references Community.slug
  bookingStatus?: BookingStatus;
  status: PropertyStatus;
  category: PropertyCategory;
  developer: string; // references Developer.slug

  startingPrice: number;
  areaSqFt: number;

  availableUnits: AvailableUnit[];

  seo?: SEO;
}
```

---

## 8. Submission handlers

All three handlers follow the same pattern: set `loading`, send a copy to the relay without waiting for it, await the EmailJS call, then set `success` or `error`. The relay's result is never shown to the visitor. They run only after validation passes.

| | Contact | Property enquiry | Brochure request |
|---|---|---|---|
| On success | Success screen, form reset | Success screen, form reset | Success message, PDF download |
| On error | Error screen with "Try Again" and WhatsApp | Error screen with "Try Again" and WhatsApp | Error message with "Try Again" |
| Analytics events | `contact_form_submit_success`, `contact_form_submit_error` | `enquiry_form_submit_success`, `enquiry_form_submit_error` | None |

Analytics events are pushed through `gtag` (`trackEvent()` in `src/lib/analytics.ts`) and carry no form data. Google Analytics itself loads only after the visitor accepts cookies.

**Contact form:** `src/components/contactUs/form/ContactForm.tsx`

```tsx
async function onSubmit(values: ContactFormValues) {
  setStatus("loading");
  relayToCrm({ formType: "contact", values });
  try {
    await sendContactEmail(values);
    setStatus("success");
    trackEvent("contact_form_submit_success");
    reset();
  } catch (error) {
    console.error("Contact form submission failed:", error);
    setStatus("error");
    trackEvent("contact_form_submit_error");
  }
}
```

**Property enquiry form:** `src/components/enquiry/EnquiryForm.tsx`

Options and default values:

```tsx
const allProperties = getAllPublishedProperties();
const priceBounds = getPriceBounds(allProperties);

const interestedInOptions = [
  ...getStatusOptions(allProperties),
  { value: "others", label: "Others" },
];
const emirateOptions = (emiratesData as EmirateData[]).map((e) => ({
  value: e.slug,
  label: e.name,
}));
const propertyTypeOptions = getCategoryOptions(allProperties);

const {
  register,
  handleSubmit,
  setValue,
  reset,
  control,
  formState: { errors },
} = useForm<EnquiryFormValues>({
  resolver: zodResolver(enquiryFormSchema),
  defaultValues: {
    fullName: "",
    email: "",
    phone: "",
    interestedIn: "",
    interestedEmirate: "",
    propertyType: "",
    budgetMin: priceBounds.min,
    budgetMax: priceBounds.max,
    message: "",
  },
});
```

Pre-fill and submit handler:

```tsx
function getLinkedProperty() {
  const slug = new URLSearchParams(window.location.search).get("property");
  return allProperties.find((p) => p.slug === slug);
}

// When arriving from a property card ("Enquiry Now" → /enquiry?property=slug),
// pre-fill the message so the team knows which property the enquiry is about.
useEffect(() => {
  const property = getLinkedProperty();
  if (!property) return;
  setValue("message", `I'm interested in ${property.name}.`);
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, []);

async function onSubmit(values: EnquiryFormValues) {
  setStatus("loading");
  relayToCrm({
    formType: "enquiry",
    values,
    propertySlug: getLinkedProperty()?.slug,
  });
  try {
    await sendEnquiryEmail(values);
    setStatus("success");
    trackEvent("enquiry_form_submit_success");
    reset();
  } catch (error) {
    console.error("Enquiry form submission failed:", error);
    setStatus("error");
    trackEvent("enquiry_form_submit_error");
  }
}
```

Budget slider:

```tsx
<RangeSlider
  min={priceBounds.min}
  max={priceBounds.max}
  step={10000}
  value={[budgetMin, budgetMax]}
  onChange={([min, max]) => {
    setValue("budgetMin", min);
    setValue("budgetMax", max);
  }}
/>
```

**Brochure request form:** `src/components/enquiry/brochure/BrochureDownloadModal.tsx`

```tsx
async function onSubmit(values: BrochureFormValues) {
  if (!property) return;
  setStatus("loading");
  relayToCrm({
    formType: "brochure",
    values,
    propertyId: property.propertyId,
  });
  try {
    await sendBrochureEmail(values, property);
    setStatus("success");

    if (property.brochureUrl) {
      const link = document.createElement("a");
      link.href = property.brochureUrl;
      link.download = "";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  } catch (error) {
    console.error("Brochure request failed:", error);
    setStatus("error");
  }
}
```

**Property helpers:** `src/lib/properties.ts`

```ts
export function getPriceBounds(properties: Property[]): {
  min: number;
  max: number;
} {
  if (properties.length === 0) return { min: 0, max: 5000000 };
  const prices = properties.map((p) => p.startingPrice);
  return {
    min: Math.floor(Math.min(...prices) / 10000) * 10000,
    max: Math.ceil(Math.max(...prices) / 10000) * 10000,
  };
}
```

```ts
export function toBrochureProperty(property: Property): BrochureProperty {
  return {
    propertyId: property.id,
    propertyName: property.name,
    brochureUrl: property.brochurePdf,
    community: getCommunityLabel(property.community),
    developer: getDeveloperLabel(property.developer),
    propertyStatus: getStatusLabel(property.status),
  };
}
```

---

## 9. EmailJS integration and parameter mapping

All sending happens in `src/lib/conatctUs/email.ts`, through `emailjs.send()` in the browser.

**Environment variables (names only)**

| Variable | Used by |
|---|---|
| `NEXT_PUBLIC_EMAILJS_SERVICE_ID` | All forms |
| `NEXT_PUBLIC_EMAILJS_PUBLIC_KEY` | All forms |
| `NEXT_PUBLIC_EMAILJS_TEMPLATE_ID` | Contact |
| `NEXT_PUBLIC_EMAILJS_ENQUIRY_TEMPLATE_ID` | Property enquiry |
| `NEXT_PUBLIC_EMAILJS_BROCHURE_TEMPLATE_ID` | Brochure request |

**Contact form mapping**

| Form field | EmailJS parameter | If empty |
|---|---|---|
| `fullName` | `name` | Required |
| `email` | `email` | Required |
| `phone` | `phone` | Required |
| `subject` | `subject` | `"General Enquiry"` |
| `message` | `message` | `"—"` |

**Property enquiry form mapping**

| Form field | EmailJS parameter | If empty / format |
|---|---|---|
| `fullName` | `name` | Required |
| `email` | `email` | Required |
| `phone` | `phone` | Required |
| `interestedIn` | `interestedIn` | `"Not specified"` |
| `interestedEmirate` | `emirate` | `"Not specified"` |
| `propertyType` | `propertyType` | `"Not specified"` |
| `budgetMin` | `budgetMin` | Changed to text, such as `"AED 590,000"` |
| `budgetMax` | `budgetMax` | Changed to text, such as `"AED 11,540,000"` |
| `message` | `message` | `"—"` |

**Brochure request form mapping**

| Source | EmailJS parameter | If missing / format |
|---|---|---|
| `values.fullName` | `name` | Required |
| `values.email` | `email` | Required |
| `values.phone` | `phone` | Required |
| `property.propertyName` | `propertyName` | Always present |
| `property.propertyId` | `propertyId` | Always present |
| `property.community` | `community` | `"Not specified"` |
| `property.developer` | `developer` | `"Not specified"` |
| `property.propertyStatus` | `propertyStatus` | `"Not specified"` |
| `property.brochureUrl` | `brochureRequested` | `"Yes — PDF available"` or `"Requested — PDF not yet uploaded"` |

**Full source:** `src/lib/conatctUs/email.ts`

```ts
import emailjs from "@emailjs/browser";
import type { ContactFormValues } from "@/lib/conatctUs/contact";
import type { EnquiryFormValues } from "@/lib/conatctUs/enquiry";
import type { BrochureFormValues } from "@/lib/conatctUs/brochure";
import type { BrochureProperty } from "@/types/brochure";

const SERVICE_ID = process.env.NEXT_PUBLIC_EMAILJS_SERVICE_ID;
const PUBLIC_KEY = process.env.NEXT_PUBLIC_EMAILJS_PUBLIC_KEY;

function assertConfigured(templateId: string | undefined, label: string) {
  if (!SERVICE_ID || !templateId || !PUBLIC_KEY) {
    throw new Error(
      `EmailJS is not configured for ${label}. Check your environment variables.`,
    );
  }
}

export async function sendContactEmail(values: ContactFormValues) {
  const templateId = process.env.NEXT_PUBLIC_EMAILJS_TEMPLATE_ID;
  assertConfigured(templateId, "contact form");

  return emailjs.send(
    SERVICE_ID!,
    templateId!,
    {
      name: values.fullName,
      email: values.email,
      phone: values.phone,
      subject: values.subject || "General Enquiry",
      message: values.message || "—",
    },
    PUBLIC_KEY!,
  );
}

export async function sendEnquiryEmail(values: EnquiryFormValues) {
  const templateId = process.env.NEXT_PUBLIC_EMAILJS_ENQUIRY_TEMPLATE_ID;
  assertConfigured(templateId, "enquiry form");

  return emailjs.send(
    SERVICE_ID!,
    templateId!,
    {
      name: values.fullName,
      email: values.email,
      phone: values.phone,
      interestedIn: values.interestedIn || "Not specified",
      emirate: values.interestedEmirate || "Not specified",
      propertyType: values.propertyType || "Not specified",
      budgetMin: `AED ${values.budgetMin.toLocaleString()}`,
      budgetMax: `AED ${values.budgetMax.toLocaleString()}`,
      message: values.message || "—",
    },
    PUBLIC_KEY!,
  );
}

export async function sendBrochureEmail(
  values: BrochureFormValues,
  property: BrochureProperty,
) {
  const templateId = process.env.NEXT_PUBLIC_EMAILJS_BROCHURE_TEMPLATE_ID;
  assertConfigured(templateId, "brochure request");

  return emailjs.send(
    SERVICE_ID!,
    templateId!,
    {
      name: values.fullName,
      email: values.email,
      phone: values.phone,
      propertyName: property.propertyName,
      propertyId: property.propertyId,
      community: property.community ?? "Not specified",
      developer: property.developer ?? "Not specified",
      propertyStatus: property.propertyStatus ?? "Not specified",
      brochureRequested: property.brochureUrl
        ? "Yes — PDF available"
        : "Requested — PDF not yet uploaded",
    },
    PUBLIC_KEY!,
  );
}
```

---

## 10. Example JSON payloads

All customer details are dummy data. For each form, the first block is the raw form data and the second is what EmailJS receives. The structure intended for the CRM is in [section 11](#11-website-relay).

### Contact form

Form values:

```json
{
  "fullName": "Test Customer",
  "email": "test.customer@example.com",
  "phone": "+971 50 000 0000",
  "subject": "Viewing request",
  "message": "Please call me about available apartments."
}
```

EmailJS parameters:

```json
{
  "name": "Test Customer",
  "email": "test.customer@example.com",
  "phone": "+971 50 000 0000",
  "subject": "Viewing request",
  "message": "Please call me about available apartments."
}
```

### Property enquiry form

Opened from `/enquiry?property=sobha-central`. Form values:

```json
{
  "fullName": "Test Customer",
  "email": "test.customer@example.com",
  "phone": "+971 50 000 0000",
  "interestedIn": "off-plan",
  "interestedEmirate": "dubai",
  "propertyType": "apartment",
  "budgetMin": 1500000,
  "budgetMax": 3000000,
  "message": "I'm interested in Sobha Central."
}
```

EmailJS parameters (number format shown for an English-language browser):

```json
{
  "name": "Test Customer",
  "email": "test.customer@example.com",
  "phone": "+971 50 000 0000",
  "interestedIn": "off-plan",
  "emirate": "dubai",
  "propertyType": "apartment",
  "budgetMin": "AED 1,500,000",
  "budgetMax": "AED 3,000,000",
  "message": "I'm interested in Sobha Central."
}
```

### Brochure request form

The handler receives two objects, `values` and `property`. They are shown together here for readability:

```json
{
  "values": {
    "fullName": "Test Customer",
    "email": "test.customer@example.com",
    "phone": "+971 50 000 0000"
  },
  "property": {
    "propertyId": "1",
    "propertyName": "Sobha Central",
    "brochureUrl": "/assets/properties/central/central.pdf",
    "community": "Sheikh Zayed Road",
    "developer": "Sobha Realty",
    "propertyStatus": "Off Plan"
  }
}
```

EmailJS parameters:

```json
{
  "name": "Test Customer",
  "email": "test.customer@example.com",
  "phone": "+971 50 000 0000",
  "propertyName": "Sobha Central",
  "propertyId": "1",
  "community": "Sheikh Zayed Road",
  "developer": "Sobha Realty",
  "propertyStatus": "Off Plan",
  "brochureRequested": "Yes — PDF available"
}
```

---

## 11. Website relay

The website now has its own server endpoint that will pass enquiries to the CRM. The browser never contacts the CRM directly.

```text
Visitor submits → zod validation
      ├──► EmailJS (unchanged) ──► success or error screen
      └──► POST /api/crm/enquiry ──► checks ──► normalized enquiry ──► CRM (disabled)
```

| Item | Value |
|---|---|
| Endpoint | `POST /api/crm/enquiry` (website only; not a public API for the CRM team to call) |
| Route file | `src/app/api/crm/enquiry/route.ts` |
| Module | `src/lib/crm/` |
| Browser hook | `src/hooks/useCrmRelay.ts` |
| **Where your API plugs in** | `src/lib/crm/contract.ts` |

### Request from the website form to the relay

`values` holds the form fields exactly as listed in sections 2 to 4.

| Field | Type | Required | Description |
|---|---|---|---|
| `formType` | `"contact"`, `"enquiry"` or `"brochure"` | Yes | Which form was used |
| `submissionId` | UUID string | Yes | Stays the same when the visitor retries with the same details |
| `sourcePage` | `string` | Yes | Page path, such as `/enquiry`, with no query string |
| `values` | object | Yes | The form fields |
| `propertySlug` | `string` | No | Property enquiry only, when opened from a property card |
| `propertyId` | `string` | Brochure only | Website property ID |
| `honeypot` | `string` | No | Hidden anti-spam field; empty for real visitors |

### Normalized enquiry: what the CRM can receive

This is the website's internal structure. It will be converted to your field names once we have your API contract. Empty optional fields are left out.

| Field | Type | Forms | Description |
|---|---|---|---|
| `submissionId` | UUID string | All | Suitable as an idempotency key or external ID |
| `submittedAt` | ISO 8601 string, UTC | All | Set by the website's server |
| `formType` | `string` | All | `contact`, `enquiry` or `brochure` |
| `sourcePage` | `string` | All | Page path |
| `customer.fullName`, `customer.email`, `customer.phone` | `string` | All | Phone is sent as typed |
| `subject` | `string` | Contact | Optional |
| `message` | `string` | Contact, Property enquiry | Optional |
| `requirements.interestedIn`, `.interestedEmirate`, `.propertyType` | `string` | Property enquiry | Optional; values from section 6 |
| `budget.min`, `budget.max` | `number` | Property enquiry | Whole AED |
| `budget.currency` | `"AED"` | Property enquiry | Always AED |
| `budget.isFullRange` | `boolean` | Property enquiry | `true` when the slider covers the full range, so it is probably not a real budget |
| `property.id`, `.slug`, `.name`, `.emirate`, `.community`, `.developer`, `.status` | `string` | Property enquiry (from a property card), Brochure | Looked up by the server, never taken from the browser |

**Contact form**

```json
{
  "submissionId": "00000000-0000-4000-8000-000000000001",
  "submittedAt": "2026-12-23T10:00:00.000Z",
  "formType": "contact",
  "sourcePage": "/contact-us",
  "customer": {
    "fullName": "Test Customer",
    "email": "test.customer@example.com",
    "phone": "+971 50 000 0000"
  },
  "subject": "Viewing request",
  "message": "Please call me about available apartments."
}
```

**Property enquiry form**

```json
{
  "submissionId": "00000000-0000-4000-8000-000000000002",
  "submittedAt": "2026-12-23T10:00:00.000Z",
  "formType": "enquiry",
  "sourcePage": "/enquiry",
  "customer": {
    "fullName": "Test Customer",
    "email": "test.customer@example.com",
    "phone": "+971 50 000 0000"
  },
  "message": "I'm interested in Sobha Central.",
  "requirements": {
    "interestedIn": "off-plan",
    "interestedEmirate": "dubai",
    "propertyType": "apartment"
  },
  "budget": {
    "min": 1500000,
    "max": 3000000,
    "currency": "AED",
    "isFullRange": false
  },
  "property": {
    "id": "1",
    "slug": "sobha-central",
    "name": "Sobha Central",
    "emirate": "Dubai",
    "community": "Sheikh Zayed Road",
    "developer": "Sobha Realty",
    "status": "Off Plan"
  }
}
```

**Brochure request form**

```json
{
  "submissionId": "00000000-0000-4000-8000-000000000003",
  "submittedAt": "2026-12-23T10:00:00.000Z",
  "formType": "brochure",
  "sourcePage": "/properties",
  "customer": {
    "fullName": "Test Customer",
    "email": "test.customer@example.com",
    "phone": "+971 50 000 0000"
  },
  "property": {
    "id": "1",
    "slug": "sobha-central",
    "name": "Sobha Central",
    "emirate": "Dubai",
    "community": "Sheikh Zayed Road",
    "developer": "Sobha Realty",
    "status": "Off Plan"
  }
}
```

### Relay responses

| HTTP | Body | Meaning |
|---|---|---|
| `200` | `{"status":"disabled"}` | Integration is off |
| `200` | `{"status":"delivered"}` | The CRM (or the local mock) confirmed the lead |
| `200` | `{"status":"simulated"}` | Test mode with no CRM address; nothing was sent |
| `200` | `{"status":"duplicate"}` | Same `submissionId` already in progress or delivered |
| `200` | `{"status":"skipped"}` | Spam, or a non-dummy email address in test mode |
| `400` | `{"status":"error","code":"invalid_enquiry","fields":["values.email"]}` | Invalid data; `invalid_json` for unreadable JSON |
| `403`, `413`, `415`, `429` | `{"status":"error","code":"…"}` | `forbidden_origin`, `payload_too_large`, `unsupported_media_type`, `rate_limited` |
| `502`, `504` | `{"status":"error","code":"…"}` | `crm_unavailable`, `crm_timeout` (after 8 seconds) |
| `503` | `{"status":"error","code":"not_configured"}` | Settings or the API contract are missing |

A lead counts as delivered only when the CRM's documented success response is received. A plain `200` is not enough, because a sign-in page can also return `200`. There are no automatic retries, to avoid duplicates.

### Authentication

Not implemented, because the method has not been supplied. The relay can add any headers your contract requires, and the credential is read only on the server. Other schemes, such as OAuth tokens or signed requests, are possible but need extra work, so please describe yours in full.

**Environment variable names:** `CRM_INTEGRATION_ENABLED`, `CRM_TEST_MODE`, `CRM_API_URL`, `CRM_API_KEY`.

---

## 12. Status and test results

| Part | Status |
|---|---|
| Relay endpoint, validation, normalized mapping, security checks | Built and tested locally |
| All three forms connected | Built and tested locally |
| EmailJS | Unchanged and still working independently |
| CRM request format, authentication and success check | **Blocked:** needs the official API contract |
| Live delivery | **Disabled.** Cannot send to an outside CRM until the contract is added |
| Production website | Not deployed |

**Test results, 23 December 2026:** 43 of 43 automated tests passed against a mock CRM, covering all three forms, field mapping, invalid data, duplicates, rate limiting, CRM errors, timeouts and credential exposure. Type checks, ESLint, formatting and the production build also passed. In a real browser, all three forms were submitted with dummy data and EmailJS blocked. No request has been sent to the real CRM.

---

## 13. Information needed from the CRM team

The preview address, https://afaq-real-estate-crm.sarangopan.chatgpt.site, asks for a ChatGPT sign-in and answers direct requests with `401 Unauthorized`. A server cannot use an API behind that sign-in.

**Needed to continue**

1. The API address and exact endpoint for creating a lead, reachable from a server.
2. Authentication method, header names, and how credentials are issued, renewed and revoked.
3. A test environment with its own credentials.
4. Request format: exact field names, types, required fields and length limits.
5. Accepted values for status, emirate and property type.
6. Success and error responses, with examples, including the ID of the created lead.
7. Whether an idempotency key or external ID is supported.

**Needed before go-live**

8. Phone format, and how numbers without a country code are handled.
9. How properties are identified, and who maintains the mapping to the website's IDs.
10. How duplicate customers are detected and merged.
11. Rate limits, expected response time and retry rules.
12. Whether callers must use fixed IP addresses. The website does not have one.
13. Where customer data is hosted, who can access it, how long it is kept, and how deletion requests are handled.
14. Whether consent and campaign (UTM) data are required. The forms do not collect them today.
15. A technical contact for outages.

Send credentials through a secure channel agreed with the website owner, never by email or chat, and do not send CRM administrator accounts.

---

## 14. Missing and inconsistent fields

These are gaps in the existing forms and data. The relay already adds the form name, page, submission ID, time and linked property.

### Missing from all three forms

| Missing | Effect on the CRM |
|---|---|
| Referrer and UTM values | Leads cannot be linked to a campaign |
| Consent value | Contact and Property enquiry show consent text but record nothing; the Brochure form shows no consent text |
| Separate first and last name | Only `fullName` exists |
| Phone country code | See below |

### Missing from individual forms

| Form | Missing |
|---|---|
| Property enquiry | A linked property, unless the visitor came from a property card |
| Property enquiry | Bedrooms, community and developer preferences |
| Brochure request | Message, budget and emirate. The relay adds the property's emirate |
| Contact | Any property reference |

### Inconsistent names and formats

| Item | Detail |
|---|---|
| Name | `fullName` in the forms, `name` in EmailJS |
| Emirate | `interestedEmirate` in the form, `emirate` in EmailJS |
| Status | `interestedIn` sends a code (`off-plan`); `propertyStatus` sends a label (`Off Plan`) |
| Phone | Three different labels. Only the length is checked, so letters and any format are accepted. The Contact label shows "(+971)", but the code is not added |
| Budget | Numbers in the form, text in EmailJS. The text uses the visitor's browser number format, so it can vary |
| Untouched budget | Sends the full range, which looks the same as a deliberate choice of that range |
| Empty values | `""` in the form, but `"Not specified"`, `"—"` or `"General Enquiry"` in EmailJS |
| Message length | 1000 characters in Contact, 500 in Property enquiry |
| Brochure availability | `brochureRequested` is a sentence, not true/false |
| Email template | Contact and Brochure requests are configured with the same EmailJS template, though they send different parameters. The template is not in the repository, so whether the property details appear in the email needs checking in EmailJS |

### Property data that needs correcting

| Item | Detail |
|---|---|
| Developers with no match in `developers.json` | `damac`, `tarrad`, `zoya`, `azure`, `ayat`, `reef`, `imtial-developers`. Brochure requests send the raw slug instead of a name |
| Communities with no match in `community.json` | `umm-al-quwain`, `majan`, `wadi-al-safa`. Same effect |
| Spelling in names and slugs | "Raw Disytrict 2", "kore by Imtiaz" (lowercase k), `imtial-developers`, "Jumaeirah Village Circle" |
| Name and slug differ | ID 22: name "Sorrento Residence", slug `sorrento-residences` |
| Developer to confirm | ID 9, "DAMAC Riverside", is listed under `binghatti` |
| No brochure file | ID 18 (Raw Disytrict 2), ID 19 (Lunara Tower), ID 20 (kore by Imtiaz) |

Match properties on `propertyId` or slug, not on name, because the names may be corrected later.

