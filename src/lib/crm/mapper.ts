import "server-only";

import {
  getAllPublishedProperties,
  getEmirateLabel,
  getPriceBounds,
  getPropertyBySlug,
  toBrochureProperty,
} from "@/lib/properties";
import type { CrmEnquiry, CrmProperty, CrmRelayRequest } from "@/lib/crm/types";
import type { Property } from "@/types/property";

function toCrmProperty(property: Property): CrmProperty {
  const { propertyId, propertyName, community, developer, propertyStatus } =
    toBrochureProperty(property);
  return {
    id: propertyId,
    slug: property.slug,
    name: propertyName,
    emirate: getEmirateLabel(property.emirate),
    community,
    developer,
    status: propertyStatus,
  };
}

/** Property details always come from our own data, never from the browser. */
function findProperty(request: CrmRelayRequest): Property | undefined {
  if (request.formType === "brochure") {
    return getAllPublishedProperties().find(
      (property) => property.id === request.propertyId,
    );
  }
  if (request.formType === "enquiry" && request.propertySlug) {
    return getPropertyBySlug(request.propertySlug);
  }
  return undefined;
}

/** Converts any of the three forms into one normalized enquiry. */
export function toCrmEnquiry(request: CrmRelayRequest): CrmEnquiry {
  const { fullName, email, phone } = request.values;
  const property = findProperty(request);

  const enquiry: CrmEnquiry = {
    submissionId: request.submissionId,
    submittedAt: new Date().toISOString(),
    formType: request.formType,
    sourcePage: request.sourcePage,
    customer: { fullName, email, phone },
    property: property && toCrmProperty(property),
  };

  if (request.formType === "contact") {
    enquiry.subject = request.values.subject || undefined;
    enquiry.message = request.values.message || undefined;
  }

  if (request.formType === "enquiry") {
    const { values } = request;
    const bounds = getPriceBounds(getAllPublishedProperties());
    enquiry.message = values.message || undefined;
    enquiry.requirements = {
      interestedIn: values.interestedIn || undefined,
      interestedEmirate: values.interestedEmirate || undefined,
      propertyType: values.propertyType || undefined,
    };
    enquiry.budget = {
      min: values.budgetMin,
      max: values.budgetMax,
      currency: "AED",
      isFullRange:
        values.budgetMin === bounds.min && values.budgetMax === bounds.max,
      isExplicit: request.budgetExplicit ?? false,
    };
  }

  return enquiry;
}
