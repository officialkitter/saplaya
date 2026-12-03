/**
 * Saplaya's public contact details, in one place. Every page (Contact, About, footer) reads from here.
 * Empty values are hidden on the site, so fill in a value only when it is real and monitored.
 */
export const CONTACT = {
  /** Shown on the site today (Help and Privacy pages). */
  email: 'info@saplaya.org',
  /** Support phone number, international format. */
  phone: '+255752444010',
  /** How the phone number is written on the site. */
  phoneDisplay: '+255 752 444 010',
  /** TODO: WhatsApp Business number in international format (digits only after +). */
  whatsapp: '',
  /** TODO: confirm the public office or hub address. */
  address: '',
  /** City shown when no street address is set. */
  city: 'Dodoma, Tanzania',
  /** TODO: support hours, e.g. 'Mon–Sat, 7:00–19:00 EAT'. */
  hours: '',
  /** TODO: Google Maps link to the hub, opened in a new tab (no embedded map, so no third-party tracking). */
  mapUrl: '',
} as const;

export const CONTACT_TOPICS = [
  { value: 'order', label: 'An order I placed' },
  { value: 'delivery', label: 'Delivery areas and times' },
  { value: 'wholesale', label: 'Wholesale and bulk buying' },
  { value: 'farmer', label: 'Selling as a farmer' },
  { value: 'account', label: 'My account' },
  { value: 'other', label: 'Something else' },
] as const;

export type ContactTopic = typeof CONTACT_TOPICS[number]['value'];

/** wa.me link for a configured WhatsApp number, or null. */
export function whatsappHref(number: string = CONTACT.whatsapp) {
  const digits = number.replace(/\D/g, '');
  return digits.length >= 8 ? `https://wa.me/${digits}` : null;
}

export function telHref(number: string = CONTACT.phone) {
  const clean = number.replace(/[^\d+]/g, '');
  return /^\+\d{8,15}$/.test(clean) ? `tel:${clean}` : null;
}
