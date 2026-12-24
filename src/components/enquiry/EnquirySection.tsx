import { Section } from "@/components/layout/Section";
import { EnquiryForm } from "@/components/enquiry/EnquiryForm";
import type { Property } from "@/types/property";

export function EnquirySection({ properties }: { properties: Property[] }) {
  return (
    <Section id="enquiry-form">
      <div className="mx-auto max-w-3xl">
        <EnquiryForm properties={properties} />
      </div>
    </Section>
  );
}
