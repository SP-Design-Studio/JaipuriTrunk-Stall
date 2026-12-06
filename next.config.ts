import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * `next dev` and `next build` both own `.next`, and Next 16 refuses to start a
   * second dev server in the same folder. Setting NEXT_DIST_DIR sends a run
   * somewhere else, so a verification build or a second server can sit alongside
   * the one you are working in. Unset in normal use and on Vercel.
   */
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  /**
   * The offline service worker must never be cached, or a fix to it would not
   * reach the iPad (see the Progressive Web Apps guide in the Next docs).
   */
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Content-Security-Policy",
            value: "default-src 'self'; script-src 'self'",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
