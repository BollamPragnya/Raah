import os from "node:os";
import path from "node:path";
import type { NextConfig } from "next";

// This machine's own IPv4 addresses (127.0.0.1 and the LAN "Network" URL). Next blocks dev assets for any other
// hostname than localhost, and the page then never hydrates: it renders, but no client code runs. Dev only.
const ownAddresses = Object.values(os.networkInterfaces()).flat().filter((a) => a?.family === "IPv4").map((a) => a!.address);

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com", pathname: "/**" },
      { protocol: "https", hostname: "images.pexels.com", pathname: "/photos/**" },
    ],
  },
  // The tenant storefront (npm run dev:tenant) keeps its own build folder so it can run beside the main site.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  allowedDevOrigins: ownAddresses,
  // This app is its own npm project: don't let a lockfile higher up move the root (also used for standalone tracing).
  turbopack: { root: path.resolve(__dirname) },
  async headers() {
    return [
      {
        // Files in public/images are served as "max-age=0" by default, so every visit re-checked all of them. They are
        // not renamed when they change, so keep this to a month (and refresh in the background for another day)
        // instead of "immutable": give a replaced picture a new file name to have visitors pick it up at once.
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=86400" }],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/terms-of-service", destination: "/terms-and-conditions", permanent: true },
      { source: "/shipping-policy", destination: "/service-delivery-policy", permanent: true },
      { source: "/delivery-policy", destination: "/service-delivery-policy", permanent: true },
      { source: "/refund-policy", destination: "/refund-and-cancellation-policy", permanent: true },
      { source: "/about", destination: "/about-us", permanent: true },
      // These have detail pages (/packages/<slug>) but no list page of their own: a link to the bare path, such as an offer's
      // "Button link", goes to the matching search instead of a 404. Not permanent, so a real list page can take over later.
      { source: "/packages", destination: "/search?type=package", permanent: false },
      { source: "/experiences", destination: "/search?type=experience", permanent: false },
    ];
  },
};

export default nextConfig;
