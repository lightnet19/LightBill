import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Loaded with Node's require instead of being bundled: ssh2 ships an
  // optional native crypto addon (.node) that Turbopack cannot bundle.
  serverExternalPackages: ['node-routeros', 'ssh2'],
};

export default nextConfig;
