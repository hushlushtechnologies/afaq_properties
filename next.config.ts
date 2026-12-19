import type { NextConfig } from "next";

const securityHeaders = [
  // Browsers must always use HTTPS for this site (remembered for 2 years).
  // Subdomains are deliberately not included, so other services on the
  // domain (mail, etc.) aren't affected.
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  // Stop other sites from showing this site inside a frame (clickjacking).
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  // Browsers must respect the declared file types.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Only send the site's origin (not full URLs) to other sites.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The site doesn't use these device features.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  // Don't advertise the framework in an "X-Powered-By" header.
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [375, 640, 750, 828, 1080, 1200, 1440, 1920, 2560],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    qualities: [75, 85, 90, 95, 100],
    minimumCacheTTL: 31536000,
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
