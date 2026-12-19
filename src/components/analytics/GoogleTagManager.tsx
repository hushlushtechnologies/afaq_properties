import { CONSENT_KEY } from "@/lib/cookie-consent-key";

export const GTM_ID = "GTM-5CS8GJXF";

/**
 * Google Tag Manager for every page, with Google Consent Mode v2.
 *
 * Everything starts as "denied", so Google tags set no cookies until the visitor
 * clicks Accept in the cookie banner (see setStoredConsent in lib/cookiee.ts).
 * Returning visitors who already accepted are granted straight away.
 */
const GTM_HEAD_SCRIPT = `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent', 'default', {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  wait_for_update: 500
});
try {
  if (localStorage.getItem('${CONSENT_KEY}') === 'granted') {
    gtag('consent', 'update', {
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted'
    });
  }
} catch (e) {}
gtag('js', new Date());
(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${GTM_ID}');
`;

/** Goes inside <head>, as early as possible. */
export function GoogleTagManagerHead() {
  return (
    <script
      id="gtm-init"
      dangerouslySetInnerHTML={{ __html: GTM_HEAD_SCRIPT }}
    />
  );
}

/** Goes right after the opening <body> tag (for visitors without JavaScript). */
export function GoogleTagManagerNoScript() {
  return (
    <noscript>
      <iframe
        src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
        height="0"
        width="0"
        style={{ display: "none", visibility: "hidden" }}
        title="Google Tag Manager"
      />
    </noscript>
  );
}
