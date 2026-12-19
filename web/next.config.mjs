import { fileURLToPath } from 'node:url';

const remotePatterns = [{ protocol: 'https', hostname: 'images.unsplash.com' }];
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (supabaseUrl) {
  const supabase = new URL(supabaseUrl);
  remotePatterns.push({
    protocol: supabase.protocol.slice(0, -1),
    hostname: supabase.hostname,
    pathname: '/storage/v1/object/public/**',
  });
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: fileURLToPath(new URL('../', import.meta.url)),
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: { cpus: 1 },
  images: {
    remotePatterns,
    deviceSizes: [360, 480, 640, 750, 828, 1080, 1200, 1600],
    imageSizes: [32, 48, 64, 96, 128, 256, 384],
    qualities: [45, 65, 75],
  },
  // Next.js keeps /500 for its own built-in page, so the address shows the server-error page instead.
  async rewrites() {
    return [{ source: '/500', destination: '/server-error' }];
  },
};

export default nextConfig;
