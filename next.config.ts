import type { NextConfig } from "next";

// Cache Components is off on purpose: every screen shows live, per-employee
// restaurant data (orders, money, stock), so nothing should be served from a cache.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
