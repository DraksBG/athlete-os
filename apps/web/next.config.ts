import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // Drizzle / pg need the Node runtime; declared per-route, not globally.
};

export default config;
