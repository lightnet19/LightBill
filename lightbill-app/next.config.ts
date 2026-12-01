import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Loaded with Node's require instead of being bundled: ssh2 ships an
  // optional native crypto addon (.node) that Turbopack cannot bundle.
  serverExternalPackages: ['node-routeros', 'ssh2'],
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders() }];
  },
};

export default nextConfig;
