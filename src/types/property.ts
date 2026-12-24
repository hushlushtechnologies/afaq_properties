export type PropertyStatus = "off-plan" | "completed" | "rental";
export type PropertyCategory =
  "apartment" | "villa" | "penthouse" | "townhouse" | "duplex";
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
    | "5-bedroom"
    | "6-bedroom"
    | "penthouse"
    | "office"
    | "commercial-units"
    | "ground-floor";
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
  communityName?: string; // from the CRM; may be a community we do not list
  bookingStatus?: BookingStatus;
  status: PropertyStatus;
  category: PropertyCategory;
  developer: string; // references Developer.slug
  developerName?: string; // from the CRM; may be a developer we do not list

  startingPrice: number;
  areaSqFt: number;

  availableUnits: AvailableUnit[];

  seo?: SEO;
}
