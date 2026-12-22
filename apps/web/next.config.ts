import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: [
    "@dantown/auth",
    "@dantown/database",
    "@dantown/shared",
    "@dantown/ui",
  ],
  experimental: {
    cpus: 2,
    agentUpgrade: "security",
  },
  async headers() {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    let supabaseOrigin = "";
    try {
      supabaseOrigin = supabaseUrl ? new URL(supabaseUrl).origin : "";
    } catch (error) {
      console.error("NEXT_PUBLIC_SUPABASE_URL is not a valid URL; CSP will use its self-only fallback.", error);
    }

    const realtimeOrigin = supabaseOrigin.startsWith("https:")
      ? supabaseOrigin.replace(/^https:/, "wss:")
      : supabaseOrigin.startsWith("http:")
        ? supabaseOrigin.replace(/^http:/, "ws:")
        : "";
    const developmentConnectSources = process.env.NODE_ENV === "production"
      ? []
      : ["http://localhost:*", "ws://localhost:*"];
    const connectSources = ["'self'", supabaseOrigin, realtimeOrigin, ...developmentConnectSources]
      .filter(Boolean)
      .join(" ");
    const scriptSources = [
      "'self'",
      "'unsafe-inline'",
      ...(process.env.NODE_ENV === "production" ? [] : ["'unsafe-eval'"]),
    ].join(" ");
    const contentSecurityPolicy = [
      "default-src 'self'",
      `script-src ${scriptSources}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      `connect-src ${connectSources} https://vitals.vercel-insights.com`,
      "frame-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");
    const securityHeaders = [
      { key: "Content-Security-Policy", value: contentSecurityPolicy },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
      ...(process.env.NODE_ENV === "production"
        ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
        : []),
    ];

    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
