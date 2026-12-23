// Dummy enquiries only. example.com addresses never belong to a real customer.
import { randomUUID } from "node:crypto";

export function contact(overrides = {}) {
  return {
    formType: "contact",
    submissionId: randomUUID(),
    sourcePage: "/contact-us",
    honeypot: "",
    values: {
      fullName: "Test Contact",
      email: "test.contact@example.com",
      phone: "+971 50 000 0001",
      subject: "Test subject",
      message: "Dummy contact message",
    },
    ...overrides,
  };
}

export function enquiry(overrides = {}) {
  return {
    formType: "enquiry",
    submissionId: randomUUID(),
    sourcePage: "/enquiry",
    honeypot: "",
    values: {
      fullName: "Test Buyer",
      email: "test.enquiry@example.com",
      phone: "+971 50 000 0002",
      interestedIn: "off-plan",
      interestedEmirate: "dubai",
      propertyType: "apartment",
      budgetMin: 1500000,
      budgetMax: 3000000,
      message: "I'm interested in Sobha Central.",
    },
    propertySlug: "sobha-central",
    budgetExplicit: true,
    ...overrides,
  };
}

export function brochure(overrides = {}) {
  return {
    formType: "brochure",
    submissionId: randomUUID(),
    sourcePage: "/properties",
    honeypot: "",
    values: {
      fullName: "Test Reader",
      email: "test.brochure@example.com",
      phone: "+971 50 000 0003",
    },
    propertyId: "1",
    ...overrides,
  };
}

/** Same enquiry with some form values replaced. */
export function withValues(request, values) {
  return { ...request, values: { ...request.values, ...values } };
}
