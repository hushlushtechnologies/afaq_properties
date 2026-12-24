import { Suspense } from "react";
import { buildMetadata } from "@/lib/seo";
import { getWebsiteProperties } from "@/lib/inventory/source";
import { PropertiesHero } from "@/components/properties/hero/PropertiesHero";
import { PropertiesListing } from "@/components/properties/grid/PropertyListing";
import { FinalCTA } from "@/components/home/cta/FinalCTA";
import { PROPERTIES_CTA_CONTENT } from "@/data/properties/properties-cta";
// import { notFound } from "next/navigation";

export const metadata = buildMetadata({
  title: "Properties",
  description:
    "Browse off-plan and secondary properties for sale across Dubai, Abu Dhabi, Sharjah, Ras Al Khaimah, and Ajman, with expert guidance from Afaq Al Manzil Properties.",
  path: "/properties",
});

// Properties can change in the CRM, so refresh the page every 5 minutes.
export const revalidate = 300;

export default async function PropertiesPage() {
  const properties = await getWebsiteProperties();

  return (
    <main>
      <PropertiesHero />
      <Suspense fallback={null}>
        <PropertiesListing properties={properties} />
        <FinalCTA {...PROPERTIES_CTA_CONTENT} />
      </Suspense>
    </main>
  );
  // notFound();
}
