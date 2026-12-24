import "server-only";

import {
  getEmirateLabel,
  getPriceBounds,
  toBrochureProperty,
} from "@/lib/properties";
import type { CrmEnquiry, CrmProperty, CrmRelayRequest } from "@/lib/crm/types";
import type { EnquiryProperties } from "@/lib/inventory/source";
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

/** Property details come from our own data or the CRM, never from the browser. */
function findProperty(
  request: CrmRelayRequest,
  known: Property[],
): Property | undefined {
  if (request.formType === "brochure") {
    return known.find((property) => property.id === request.propertyId);
  }
  if (request.formType === "enquiry" && request.propertySlug) {
    return known.find((property) => property.slug === request.propertySlug);
  }
  return undefined;
}

/** Converts any of the three forms into one normalized enquiry. */
export function toCrmEnquiry(
  request: CrmRelayRequest,
  { current, known }: EnquiryProperties,
): CrmEnquiry {
  const { fullName, email, phone } = request.values;
  const property = findProperty(request, known);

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
    const bounds = getPriceBounds(current);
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
