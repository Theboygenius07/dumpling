import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  // Server-only database drivers stay out of the bundle.
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
  // The demo cycle is read from disk at runtime; ship it with the function that loads it.
  outputFileTracingIncludes: { "/api/seed": ["./data/seed-cache.json"] },
  async headers() {
    return [
      // The widget runs on other people's sites and imports these as modules,
      // which browsers fetch with CORS. Versioned names, so they never change.
      {
        source: "/vendor/:file*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      { source: "/widget.js", headers: [{ key: "Cache-Control", value: "public, max-age=300" }] },
    ];
  },
};
export default config;
