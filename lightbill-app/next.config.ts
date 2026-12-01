import type { NextConfig } from "next";
import { apiHeaders, securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Loaded with Node's require instead of being bundled: ssh2 ships an
  // optional native crypto addon (.node) that Turbopack cannot bundle.
  serverExternalPackages: ['node-routeros', 'ssh2'],
  poweredByHeader: false,
  // Local OCR reads its language data from node_modules at run time.
  outputFileTracingIncludes: {
    '/api/**': ['./node_modules/@tesseract.js-data/ind/4.0.0_best_int/**'],
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders() },
      // Pages receive a per-request nonce CSP from src/proxy.ts.
      { source: '/api/:path*', headers: apiHeaders() },
    ];
  },
};

export default nextConfig;
