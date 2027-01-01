import type { NextConfig } from "next";

/**
 * The Convex deployment's HTTP address (…convex.site), where sign-in and its
 * Discord callback are handled. `npx convex deploy` sets NEXT_PUBLIC_CONVEX_URL
 * (…convex.cloud) for the build; the site address is the same name on .convex.site.
 */
function convexSiteUrl() {
  const explicit = process.env.NEXT_PUBLIC_CONVEX_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const cloud = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!cloud || !/\.convex\.cloud\/?$/.test(cloud)) return null;
  return cloud.replace(/\/$/, "").replace(/\.convex\.cloud$/, ".convex.site");
}

const nextConfig: NextConfig = {
  typescript: { ignoreBuildErrors: true },
  // When the auth address is set to this website's own domain, Discord sends people
  // back to bookreading.space/api/auth/…, and Convex checks sign-in tokens against
  // bookreading.space/.well-known/…. Neither exists in the Next app, so they are
  // passed on to Convex, where sign-in actually lives.
  async rewrites() {
    const site = convexSiteUrl();
    if (!site) return [];
    return [
      { source: "/api/auth/:path*", destination: `${site}/api/auth/:path*` },
      { source: "/.well-known/openid-configuration", destination: `${site}/.well-known/openid-configuration` },
      { source: "/.well-known/jwks.json", destination: `${site}/.well-known/jwks.json` },
    ];
  },
};

export default nextConfig;
