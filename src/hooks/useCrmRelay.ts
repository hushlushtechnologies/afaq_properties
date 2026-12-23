"use client";

import { useRef } from "react";
import type { CrmFormSubmission, CrmRelayRequest } from "@/lib/crm/types";

/**
 * Sends a copy of an enquiry to our own server, which decides whether it goes
 * to the CRM. It never throws, is never awaited and has no visible result, so
 * it cannot affect EmailJS delivery or what the visitor sees.
 */
export function useCrmRelay() {
  const honeypotRef = useRef<HTMLInputElement>(null);
  const lastSubmission = useRef({ content: "", id: "" });

  function relayToCrm(submission: CrmFormSubmission) {
    try {
      // "Try Again" with the same details keeps the same ID, so the server can
      // recognise the repeat. Changed details count as a new enquiry.
      const content = JSON.stringify(submission);
      if (lastSubmission.current.content !== content) {
        lastSubmission.current = { content, id: crypto.randomUUID() };
      }

      const request: CrmRelayRequest = {
        ...submission,
        submissionId: lastSubmission.current.id,
        sourcePage: window.location.pathname,
        honeypot: honeypotRef.current?.value ?? "",
      };

      void fetch("/api/crm/enquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        // Finish sending even if the visitor leaves the page.
        keepalive: true,
      }).catch(() => {});
    } catch {
      // The CRM copy is optional. The enquiry email must always go ahead.
    }
  }

  return { relayToCrm, honeypotRef };
}
