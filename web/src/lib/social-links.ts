export type SocialNetwork = 'instagram' | 'facebook' | 'linkedin' | 'x';

export const SOCIAL_LABEL: Record<SocialNetwork, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  x: 'X (Twitter)',
};

/** Only https links are shown; empty or malformed values hide the icon. */
export function cleanSocialUrl(value: string | undefined | null) {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function socialLinks(env: Partial<Record<SocialNetwork, string | undefined>>) {
  return (Object.keys(SOCIAL_LABEL) as SocialNetwork[])
    .map((network) => ({ network, label: SOCIAL_LABEL[network], href: cleanSocialUrl(env[network]) }))
    .filter((link): link is { network: SocialNetwork; label: string; href: string } => Boolean(link.href));
}

/** Next.js inlines NEXT_PUBLIC_* only when read literally, so list them here. */
export function configuredSocialLinks() {
  return socialLinks({
    instagram: process.env.NEXT_PUBLIC_SAPLAYA_INSTAGRAM_URL,
    facebook: process.env.NEXT_PUBLIC_SAPLAYA_FACEBOOK_URL,
    linkedin: process.env.NEXT_PUBLIC_SAPLAYA_LINKEDIN_URL,
    x: process.env.NEXT_PUBLIC_SAPLAYA_X_URL,
  });
}
