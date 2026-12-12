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
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          // Keep the static HTML bootstrap intact. This is a resource policy, not
          // an allowlist for inline Next.js scripts. The pinned offline shell
          // generates its own per-build script hashes.
          ...(process.env.NODE_ENV === "production"
            ? [
                {
                  key: "Content-Security-Policy",
                  value: [
                    "base-uri 'none'",
                    "object-src 'none'",
                    "frame-ancestors 'none'",
                    "frame-src 'none'",
                    "form-action 'self'",
                    "connect-src 'self'",
                    "font-src 'self'",
                    "img-src 'self' data: blob:",
                    "worker-src 'self'",
                    "manifest-src 'self'",
                    "script-src-attr 'none'",
                  ].join("; "),
                },
              ]
            : []),
        ],
      },
    ];
  },
};
export default config;
