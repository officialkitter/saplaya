/**
 * Suggests a display currency from where the shopper is. Shared logic for web and mobile:
 * keep mobile/src/lib/currency-region.ts identical.
 *
 * Order of evidence: the country of a detected location, then the country of the device time
 * zone (works without any permission), then the region in the device language, then USD.
 * A currency the shopper picked themselves always wins over a suggestion.
 */

const EUR = 'EUR';

/** ISO 3166 country code -> ISO 4217 currency. */
export const COUNTRY_CURRENCY: Record<string, string> = {
  // Africa
  TZ: 'TZS', KE: 'KES', UG: 'UGX', RW: 'RWF', BI: 'BIF', CD: 'CDF', SS: 'SSP', ET: 'ETB', SO: 'SOS', DJ: 'DJF', ER: 'ERN',
  MZ: 'MZN', MW: 'MWK', ZM: 'ZMW', ZW: 'USD', BW: 'BWP', NA: 'NAD', ZA: 'ZAR', LS: 'LSL', SZ: 'SZL', MG: 'MGA', MU: 'MUR',
  SC: 'SCR', KM: 'KMF', YT: 'EUR', RE: 'EUR', AO: 'AOA', NG: 'NGN', GH: 'GHS', SL: 'SLE', LR: 'LRD', GM: 'GMD', GN: 'GNF', CV: 'CVE', ST: 'STN',
  MR: 'MRU', MA: 'MAD', DZ: 'DZD', TN: 'TND', LY: 'LYD', EG: 'EGP', SD: 'SDG',
  SN: 'XOF', CI: 'XOF', ML: 'XOF', BF: 'XOF', NE: 'XOF', TG: 'XOF', BJ: 'XOF', GW: 'XOF',
  CM: 'XAF', GA: 'XAF', CG: 'XAF', CF: 'XAF', TD: 'XAF', GQ: 'XAF',
  // Middle East
  AE: 'AED', SA: 'SAR', QA: 'QAR', KW: 'KWD', BH: 'BHD', OM: 'OMR', YE: 'YER', JO: 'JOD', LB: 'LBP', SY: 'SYP', IQ: 'IQD',
  IR: 'IRR', IL: 'ILS', PS: 'ILS', TR: 'TRY',
  // Asia
  IN: 'INR', PK: 'PKR', BD: 'BDT', LK: 'LKR', NP: 'NPR', BT: 'BTN', MV: 'MVR', AF: 'AFN', CN: 'CNY', HK: 'HKD', MO: 'MOP',
  TW: 'TWD', JP: 'JPY', KR: 'KRW', MN: 'MNT', SG: 'SGD', MY: 'MYR', ID: 'IDR', PH: 'PHP', TH: 'THB', VN: 'VND', KH: 'KHR',
  LA: 'LAK', MM: 'MMK', BN: 'BND', TL: 'USD', KZ: 'KZT', UZ: 'UZS', KG: 'KGS', TJ: 'TJS', TM: 'TMT', AZ: 'AZN', GE: 'GEL',
  AM: 'AMD',
  // Europe
  GB: 'GBP', IE: EUR, FR: EUR, DE: EUR, NL: EUR, BE: EUR, LU: EUR, AT: EUR, IT: EUR, ES: EUR, PT: EUR, GR: EUR, FI: EUR,
  EE: EUR, LV: EUR, LT: EUR, SK: EUR, SI: EUR, HR: EUR, MT: EUR, CY: EUR, MC: EUR, SM: EUR, VA: EUR, AD: EUR, ME: EUR, XK: EUR,
  CH: 'CHF', LI: 'CHF', NO: 'NOK', SE: 'SEK', DK: 'DKK', IS: 'ISK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN',
  RS: 'RSD', BA: 'BAM', MK: 'MKD', AL: 'ALL', MD: 'MDL', UA: 'UAH', BY: 'BYN', RU: 'RUB', GI: 'GIP', JE: 'GBP', GG: 'GBP', IM: 'GBP',
  // Americas
  US: 'USD', CA: 'CAD', MX: 'MXN', GT: 'GTQ', BZ: 'BZD', HN: 'HNL', SV: 'USD', NI: 'NIO', CR: 'CRC', PA: 'PAB', CU: 'CUP',
  DO: 'DOP', HT: 'HTG', JM: 'JMD', TT: 'TTD', BS: 'BSD', BB: 'BBD', AG: 'XCD', DM: 'XCD', GD: 'XCD', KN: 'XCD', LC: 'XCD',
  VC: 'XCD', PR: 'USD', CO: 'COP', VE: 'VES', EC: 'USD', PE: 'PEN', BO: 'BOB', CL: 'CLP', AR: 'ARS', UY: 'UYU', PY: 'PYG',
  BR: 'BRL', GY: 'GYD', SR: 'SRD', BM: 'BMD', KY: 'KYD', AW: 'AWG', CW: 'XCG',
  // Oceania
  AU: 'AUD', NZ: 'NZD', FJ: 'FJD', PG: 'PGK', SB: 'SBD', VU: 'VUV', WS: 'WST', TO: 'TOP', NC: 'XPF', PF: 'XPF', KI: 'AUD',
};

/** IANA time zone -> country, for zones whose country is unambiguous. */
export const TIMEZONE_COUNTRY: Record<string, string> = {
  'Africa/Dar_es_Salaam': 'TZ', 'Africa/Nairobi': 'KE', 'Africa/Kampala': 'UG', 'Africa/Kigali': 'RW', 'Africa/Bujumbura': 'BI',
  'Africa/Kinshasa': 'CD', 'Africa/Lubumbashi': 'CD', 'Africa/Juba': 'SS', 'Africa/Addis_Ababa': 'ET', 'Africa/Mogadishu': 'SO',
  'Africa/Djibouti': 'DJ', 'Africa/Asmara': 'ER', 'Africa/Maputo': 'MZ', 'Africa/Blantyre': 'MW', 'Africa/Lusaka': 'ZM',
  'Africa/Harare': 'ZW', 'Africa/Gaborone': 'BW', 'Africa/Windhoek': 'NA', 'Africa/Johannesburg': 'ZA', 'Africa/Maseru': 'LS',
  'Africa/Mbabane': 'SZ', 'Indian/Antananarivo': 'MG', 'Indian/Mauritius': 'MU', 'Indian/Mahe': 'SC', 'Indian/Comoro': 'KM',
  'Indian/Mayotte': 'YT', 'Indian/Reunion': 'RE', 'Africa/Luanda': 'AO', 'Africa/Lagos': 'NG', 'Africa/Accra': 'GH',
  'Africa/Freetown': 'SL', 'Africa/Monrovia': 'LR', 'Africa/Banjul': 'GM', 'Africa/Conakry': 'GN', 'Atlantic/Cape_Verde': 'CV',
  'Africa/Sao_Tome': 'ST', 'Africa/Nouakchott': 'MR', 'Africa/Casablanca': 'MA', 'Africa/El_Aaiun': 'MA', 'Africa/Algiers': 'DZ',
  'Africa/Tunis': 'TN', 'Africa/Tripoli': 'LY', 'Africa/Cairo': 'EG', 'Africa/Khartoum': 'SD', 'Africa/Dakar': 'SN',
  'Africa/Abidjan': 'CI', 'Africa/Bamako': 'ML', 'Africa/Ouagadougou': 'BF', 'Africa/Niamey': 'NE', 'Africa/Lome': 'TG',
  'Africa/Porto-Novo': 'BJ', 'Africa/Bissau': 'GW', 'Africa/Douala': 'CM', 'Africa/Libreville': 'GA', 'Africa/Brazzaville': 'CG',
  'Africa/Bangui': 'CF', 'Africa/Ndjamena': 'TD', 'Africa/Malabo': 'GQ',
  'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW', 'Asia/Bahrain': 'BH', 'Asia/Muscat': 'OM',
  'Asia/Aden': 'YE', 'Asia/Amman': 'JO', 'Asia/Beirut': 'LB', 'Asia/Damascus': 'SY', 'Asia/Baghdad': 'IQ', 'Asia/Tehran': 'IR',
  'Asia/Jerusalem': 'IL', 'Asia/Tel_Aviv': 'IL', 'Asia/Gaza': 'PS', 'Asia/Hebron': 'PS', 'Europe/Istanbul': 'TR', 'Asia/Istanbul': 'TR',
  'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Karachi': 'PK', 'Asia/Dhaka': 'BD', 'Asia/Colombo': 'LK', 'Asia/Kathmandu': 'NP',
  'Asia/Katmandu': 'NP', 'Asia/Thimphu': 'BT', 'Indian/Maldives': 'MV', 'Asia/Kabul': 'AF', 'Asia/Shanghai': 'CN', 'Asia/Urumqi': 'CN',
  'Asia/Hong_Kong': 'HK', 'Asia/Macau': 'MO', 'Asia/Taipei': 'TW', 'Asia/Tokyo': 'JP', 'Asia/Seoul': 'KR', 'Asia/Ulaanbaatar': 'MN',
  'Asia/Singapore': 'SG', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Kuching': 'MY', 'Asia/Jakarta': 'ID', 'Asia/Makassar': 'ID',
  'Asia/Jayapura': 'ID', 'Asia/Pontianak': 'ID', 'Asia/Manila': 'PH', 'Asia/Bangkok': 'TH', 'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Saigon': 'VN', 'Asia/Phnom_Penh': 'KH', 'Asia/Vientiane': 'LA', 'Asia/Yangon': 'MM', 'Asia/Rangoon': 'MM',
  'Asia/Brunei': 'BN', 'Asia/Dili': 'TL', 'Asia/Almaty': 'KZ', 'Asia/Qostanay': 'KZ', 'Asia/Aqtobe': 'KZ', 'Asia/Aqtau': 'KZ',
  'Asia/Tashkent': 'UZ', 'Asia/Samarkand': 'UZ', 'Asia/Bishkek': 'KG', 'Asia/Dushanbe': 'TJ', 'Asia/Ashgabat': 'TM',
  'Asia/Baku': 'AZ', 'Asia/Tbilisi': 'GE', 'Asia/Yerevan': 'AM',
  'Europe/London': 'GB', 'Europe/Dublin': 'IE', 'Europe/Paris': 'FR', 'Europe/Berlin': 'DE', 'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE', 'Europe/Luxembourg': 'LU', 'Europe/Vienna': 'AT', 'Europe/Rome': 'IT', 'Europe/Madrid': 'ES',
  'Atlantic/Canary': 'ES', 'Europe/Lisbon': 'PT', 'Atlantic/Madeira': 'PT', 'Atlantic/Azores': 'PT', 'Europe/Athens': 'GR',
  'Europe/Helsinki': 'FI', 'Europe/Tallinn': 'EE', 'Europe/Riga': 'LV', 'Europe/Vilnius': 'LT', 'Europe/Bratislava': 'SK',
  'Europe/Ljubljana': 'SI', 'Europe/Zagreb': 'HR', 'Europe/Malta': 'MT', 'Asia/Nicosia': 'CY', 'Europe/Nicosia': 'CY',
  'Europe/Monaco': 'MC', 'Europe/San_Marino': 'SM', 'Europe/Vatican': 'VA', 'Europe/Andorra': 'AD', 'Europe/Podgorica': 'ME',
  'Europe/Zurich': 'CH', 'Europe/Vaduz': 'LI', 'Europe/Oslo': 'NO', 'Europe/Stockholm': 'SE', 'Europe/Copenhagen': 'DK',
  'Atlantic/Reykjavik': 'IS', 'Europe/Warsaw': 'PL', 'Europe/Prague': 'CZ', 'Europe/Budapest': 'HU', 'Europe/Bucharest': 'RO',
  'Europe/Sofia': 'BG', 'Europe/Belgrade': 'RS', 'Europe/Sarajevo': 'BA', 'Europe/Skopje': 'MK', 'Europe/Tirane': 'AL',
  'Europe/Chisinau': 'MD', 'Europe/Kyiv': 'UA', 'Europe/Kiev': 'UA', 'Europe/Minsk': 'BY', 'Europe/Moscow': 'RU',
  'Europe/Samara': 'RU', 'Asia/Yekaterinburg': 'RU', 'Asia/Novosibirsk': 'RU', 'Asia/Vladivostok': 'RU', 'Europe/Gibraltar': 'GI',
  'Europe/Jersey': 'JE', 'Europe/Guernsey': 'GG', 'Europe/Isle_of_Man': 'IM',
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Los_Angeles': 'US', 'America/Phoenix': 'US',
  'America/Anchorage': 'US', 'Pacific/Honolulu': 'US', 'America/Detroit': 'US', 'America/Indiana/Indianapolis': 'US',
  'America/Boise': 'US', 'America/Puerto_Rico': 'PR', 'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Edmonton': 'CA',
  'America/Winnipeg': 'CA', 'America/Halifax': 'CA', 'America/St_Johns': 'CA', 'America/Regina': 'CA', 'America/Mexico_City': 'MX',
  'America/Monterrey': 'MX', 'America/Tijuana': 'MX', 'America/Cancun': 'MX', 'America/Guatemala': 'GT', 'America/Belize': 'BZ',
  'America/Tegucigalpa': 'HN', 'America/El_Salvador': 'SV', 'America/Managua': 'NI', 'America/Costa_Rica': 'CR',
  'America/Panama': 'PA', 'America/Havana': 'CU', 'America/Santo_Domingo': 'DO', 'America/Port-au-Prince': 'HT',
  'America/Jamaica': 'JM', 'America/Port_of_Spain': 'TT', 'America/Nassau': 'BS', 'America/Barbados': 'BB', 'America/Bogota': 'CO',
  'America/Caracas': 'VE', 'America/Guayaquil': 'EC', 'America/Lima': 'PE', 'America/La_Paz': 'BO', 'America/Santiago': 'CL',
  'America/Argentina/Buenos_Aires': 'AR', 'America/Buenos_Aires': 'AR', 'America/Montevideo': 'UY', 'America/Asuncion': 'PY',
  'America/Sao_Paulo': 'BR', 'America/Manaus': 'BR', 'America/Fortaleza': 'BR', 'America/Recife': 'BR', 'America/Bahia': 'BR',
  'America/Guyana': 'GY', 'America/Paramaribo': 'SR', 'Atlantic/Bermuda': 'BM', 'America/Cayman': 'KY', 'America/Aruba': 'AW',
  'America/Curacao': 'CW',
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Brisbane': 'AU', 'Australia/Perth': 'AU',
  'Australia/Adelaide': 'AU', 'Australia/Darwin': 'AU', 'Australia/Hobart': 'AU', 'Pacific/Auckland': 'NZ', 'Pacific/Fiji': 'FJ',
  'Pacific/Port_Moresby': 'PG', 'Pacific/Guadalcanal': 'SB', 'Pacific/Efate': 'VU', 'Pacific/Apia': 'WS', 'Pacific/Tongatapu': 'TO',
  'Pacific/Noumea': 'NC', 'Pacific/Tahiti': 'PF', 'Pacific/Tarawa': 'KI',
};

export const FALLBACK_CURRENCY = 'USD';

export function localeRegion(locale: string): string | null {
  return locale.split(/[-_]/).slice(1).find((part) => /^[A-Za-z]{2}$/.test(part))?.toUpperCase() ?? null;
}

export function deviceTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** Best guess of the shopper's country without asking for any permission. */
export function guessCountry(timeZone: string | null, locale: string | null): string | null {
  return (timeZone && TIMEZONE_COUNTRY[timeZone]) || (locale && localeRegion(locale)) || null;
}

/**
 * The currency to suggest. `available` limits the answer to currencies with an exchange rate;
 * when the country's own currency has none, USD is suggested, then TZS.
 */
export function suggestCurrency({ countryCode, timeZone, locale, available }: {
  countryCode?: string | null;
  timeZone?: string | null;
  locale?: string | null;
  available?: Record<string, unknown>;
}): string {
  const country = countryCode?.toUpperCase() || guessCountry(timeZone ?? null, locale ?? null);
  const wanted = (country && COUNTRY_CURRENCY[country]) || FALLBACK_CURRENCY;
  if (!available || available[wanted] !== undefined) return wanted;
  return available[FALLBACK_CURRENCY] !== undefined ? FALLBACK_CURRENCY : 'TZS';
}
