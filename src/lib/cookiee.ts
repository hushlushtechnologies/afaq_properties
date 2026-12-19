import { useSyncExternalStore } from "react";
import { CONSENT_KEY } from "@/lib/cookie-consent-key";

export { CONSENT_KEY };
export type ConsentStatus = "granted" | "denied" | null;

const CONSENT_EVENT = "cookie-consent-change";

type Gtag = (...args: unknown[]) => void;

export function getStoredConsent(): ConsentStatus {
  if (typeof window === "undefined") return null;
  const value = localStorage.getItem(CONSENT_KEY);
  return value === "granted" || value === "denied" ? value : null;
}

/** Tells Google Tag Manager / Google tags (Consent Mode v2) about the choice. */
export function updateGoogleConsent(status: "granted" | "denied") {
  const gtag = (window as unknown as { gtag?: Gtag }).gtag;
  gtag?.("consent", "update", {
    ad_storage: status,
    ad_user_data: status,
    ad_personalization: status,
    analytics_storage: status,
  });
}

export function setStoredConsent(status: "granted" | "denied") {
  localStorage.setItem(CONSENT_KEY, status);
  updateGoogleConsent(status);
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: status }));
}

function subscribe(onChange: () => void) {
  window.addEventListener(CONSENT_EVENT, onChange);
  window.addEventListener("storage", onChange); // other tabs
  return () => {
    window.removeEventListener(CONSENT_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * The visitor's cookie choice, kept in sync across components.
 * Returns `undefined` during server rendering and hydration (choice unknown yet),
 * then `"granted"`, `"denied"` or `null` (not chosen) in the browser.
 */
export function useConsent(): ConsentStatus | undefined {
  return useSyncExternalStore<ConsentStatus | undefined>(
    subscribe,
    getStoredConsent,
    () => undefined,
  );
}
