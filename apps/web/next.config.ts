import type { NextConfig } from "next";
const config: NextConfig = {
  transpilePackages: ["@buyout/engine", "@buyout/excel"],
  serverExternalPackages: ["exceljs"],
  poweredByHeader: false,
  // A page loaded ahead of a click is reusable for 30 seconds, not Next's five
  // minutes, so research opened from a link stays close to the database.
  experimental: { staleTimes: { static: 30 } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};
export default config;
