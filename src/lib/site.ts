/**
 * The site's public address, always without a trailing slash, so paths can be
 * appended safely: `${SITE_URL}/about-us` → https://www.example.com/about-us.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  "https://www.afaqalmanzilproperties.com"
).replace(/\/+$/, "");
