import type { NextConfig } from "next";

const api = process.env.ENIX_API_ORIGIN ?? "http://127.0.0.1:5080";
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  transpilePackages: ["@enix/ui", "@enix/i18n", "@enix/api-client"],
  async rewrites() {
    return [{ source: "/api/:path*", destination: api + "/api/:path*" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};
export default config;
