export interface FooterLink {
  label: string;
  href: string;
  /** Set to false to hide the link (e.g. while a page is switched off). */
  enabled?: boolean;
}

export const FOOTER_EXPLORE_LINKS: FooterLink[] = [
  { label: "Properties", href: "/properties" },
  { label: "Off-Plan", href: "/off-plan", enabled: false },
  { label: "Ready", href: "/ready", enabled: false },
  { label: "Rental", href: "/rental", enabled: false },
  { label: "Location", href: "/#locations", enabled: false },
  { label: "FAQ", href: "/#faq", enabled: false },
];

export const FOOTER_COMPANY_LINKS: FooterLink[] = [
  { label: "About Us", href: "/about-us" },
  { label: "Our Team", href: "/#team", enabled: false },
  { label: "Services", href: "/services" },
  { label: "Contact Us", href: "/contact-us" },
  { label: "Careers", href: "/careers" },
];

export const FOOTER_LEGAL_LINKS: FooterLink[] = [
  { label: "Privacy Policy", href: "/privacy-policy" },
  { label: "Terms & Conditions", href: "/terms-conditions" },
  { label: "Cookie Settings", href: "#cookie-settings" },
];

export const COMPANY_CONTACT = {
  phones: ["+971 54 581 3201"],
  email: "info@afaqalmanzilproperties.com",
  address:
    "AL Zarooni Building - Office no - 501 Sheikh Zayed Rd - near insurance market metro - Al Barsha First - Al Barsha - Dubai",
  googleMapsUrl: "https://maps.app.goo.gl/PA2BdwifAnzWsa7w6",
};
