import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/auth', '/checkout', '/orders', '/account', '/login', '/farmers/login', '/staff/login', '/api', '/m/'],
    },
    sitemap: 'https://www.saplaya.org/sitemap.xml',
    host: 'https://www.saplaya.org',
  };
}
