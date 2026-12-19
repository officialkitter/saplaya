/** Shared by the admin panel and the e-Office: language choices and phone links for messages. */

/** Common languages first; any other ISO 639-1 code can be typed. */
export const MESSAGE_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' }, { code: 'sw', label: 'Swahili' }, { code: 'fr', label: 'French' },
  { code: 'ar', label: 'Arabic' }, { code: 'pt', label: 'Portuguese' }, { code: 'es', label: 'Spanish' },
  { code: 'hi', label: 'Hindi' }, { code: 'gu', label: 'Gujarati' }, { code: 'zh', label: 'Chinese' },
  { code: 'so', label: 'Somali' }, { code: 'am', label: 'Amharic' }, { code: 'rw', label: 'Kinyarwanda' },
  { code: 'lg', label: 'Luganda' },
];

export const languageName = (code: string) => {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code; } catch { return code; }
};

/** International digits for tel:, sms: and wa.me links (Tanzanian 0… numbers become 255…). */
export function phoneDigits(phone: string) {
  const digits = phone.replace(/\D/g, '');
  return digits.startsWith('0') ? `255${digits.slice(1)}` : digits;
}

export const telLink = (phone: string) => `tel:+${phoneDigits(phone)}`;
export const smsLink = (phone: string, body: string) => `sms:+${phoneDigits(phone)}?body=${encodeURIComponent(body)}`;
export const whatsappLink = (phone: string, body: string) => `https://wa.me/${phoneDigits(phone)}?text=${encodeURIComponent(body)}`;
