/**
 * Holidays and special days the site celebrates. Fixed-date Tanzanian holidays and the festive
 * season are built in; days whose dates are announced each year (Eid, Easter, Maulid) or special
 * days of our own come from staff through the API.
 */
export type OccasionTheme = 'christmas' | 'new_year' | 'national' | 'eid' | 'celebration';
export type Occasion = { id: string; title: string; message: string; theme: OccasionTheme; starts_on: string; ends_on: string };

type Fixed = { id: string; title: string; lines: string[]; theme: OccasionTheme; from: [number, number]; to: [number, number]; rank: number };

/**
 * Month and day (1-based). A higher rank wins when two overlap: a holiday beats a season.
 * Every day greets people warmly: a welcoming title and a few lines that take turns, one per day.
 */
const FIXED: Fixed[] = [
  { id: 'new-year', title: 'A warm welcome to {year}', theme: 'new_year', from: [12, 31], to: [1, 2], rank: 3, lines: [
    'May the year ahead bring good health, peace and a full table to your home.',
    'Thank you for a wonderful year together. Here is to an even better one.',
    'New year, fresh start, fresh food. We are so glad you are here.',
  ] },
  { id: 'zanzibar-revolution', title: 'A proud Zanzibar Revolution Day', theme: 'national', from: [1, 12], to: [1, 12], rank: 2, lines: [
    'Celebrating Zanzibar and everyone who calls the islands home.',
    'Wishing you a proud and peaceful Revolution Day.',
  ] },
  { id: 'karume', title: 'Honouring Karume Day together', theme: 'national', from: [4, 7], to: [4, 7], rank: 2, lines: [
    'Remembering Sheikh Abeid Amani Karume with gratitude.',
    'A day to remember, give thanks and be together.',
  ] },
  { id: 'union', title: 'Happy Union Day, one Tanzania', theme: 'national', from: [4, 26], to: [4, 26], rank: 2, lines: [
    'Two shores, one family. Wishing you a joyful Union Day.',
    'Celebrating the bond that makes us one nation.',
  ] },
  { id: 'labour', title: 'Thank you, hands that feed us', theme: 'celebration', from: [5, 1], to: [5, 1], rank: 2, lines: [
    'To everyone who grows, packs and delivers our food: today is yours.',
    'Every fresh basket starts with someone’s hard work. Happy Workers’ Day.',
  ] },
  { id: 'saba-saba', title: 'Welcome to Saba Saba', theme: 'national', from: [7, 7], to: [7, 7], rank: 2, lines: [
    'Celebrating Tanzanian trade, makers and the markets that bring us together.',
    'Wishing you a bright and busy Saba Saba.',
  ] },
  { id: 'nane-nane', title: 'Happy Nane Nane, dear farmers', theme: 'national', from: [8, 1], to: [8, 8], rank: 2, lines: [
    'Every meal begins on a farm. Thank you to the farmers who feed Tanzania.',
    'A week to celebrate the land, the harvest and the hands behind it.',
    'From their fields to your table: thank you, farmers.',
  ] },
  { id: 'nyerere', title: 'Remembering Julius Nyerere', theme: 'national', from: [10, 14], to: [10, 14], rank: 2, lines: [
    'Remembering the Father of the Nation with gratitude and pride.',
    'A day to honour unity, peace and the spirit of togetherness.',
  ] },
  { id: 'independence', title: 'Happy Independence Day, Tanzania', theme: 'national', from: [12, 9], to: [12, 9], rank: 2, lines: [
    'Celebrating Tanzania’s freedom and everyone who makes it home.',
    'Wishing you a proud and joyful Independence Day.',
  ] },
  // Inside the Christmas season, so it keeps the festive look (theme 'christmas') with its own words.
  { id: 'boxing-day', title: 'Happy Boxing Day from Saplaya', theme: 'christmas', from: [12, 26], to: [12, 26], rank: 2, lines: [
    'Rest, share the leftovers and let us restock the kitchen. Happy Boxing Day.',
    'A day for family, giving and good food. Happy Boxing Day from all of us.',
  ] },
  { id: 'christmas', title: 'Merry Christmas from all of us at Saplaya', theme: 'christmas', from: [12, 1], to: [12, 30], rank: 1, lines: [
    'Wishing you and your family a Merry Christmas full of joy, peace and good food.',
    'Merry Christmas! May your home be warm, your table full and your heart at peace.',
    'Christmas is better shared. Gather your loved ones, and we will bring the food.',
    'From our farmers, vendors and riders to your family: a very Merry Christmas.',
  ] },
];

/** Warm lines for days staff announce without a message of their own. */
const THEME_LINES: Record<OccasionTheme, string[]> = {
  christmas: FIXED[FIXED.length - 1].lines,
  new_year: FIXED[0].lines,
  national: ['Celebrating this proud day with you and your family.'],
  eid: ['Eid Mubarak. May your home be filled with peace, blessings and a full table.', 'Wishing you and your loved ones a joyful and blessed Eid.'],
  celebration: ['Thank you for celebrating with us. You are always welcome at Saplaya.'],
};

/** One line per day, taking turns, so the greeting feels fresh each visit. */
function lineFor(lines: string[], day: string) {
  if (!lines.length) return '';
  const index = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  return lines[(Number.isFinite(index) ? index : 0) % lines.length];
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Today in Tanzania as YYYY-MM-DD. */
export function tanzaniaDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dar_es_Salaam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The built-in occasion for a day, if any (the highest ranked when several overlap). */
export function builtInOccasion(day: string): Occasion | null {
  const [year, month, date] = day.split('-').map(Number);
  const key = month * 100 + date;
  let best: Fixed | null = null;
  for (const fixed of FIXED) {
    const from = fixed.from[0] * 100 + fixed.from[1];
    const to = fixed.to[0] * 100 + fixed.to[1];
    const inside = from <= to ? key >= from && key <= to : key >= from || key <= to;
    if (inside && (!best || fixed.rank > best.rank)) best = fixed;
  }
  if (!best) return null;
  // Across the year end the New Year is the one starting on 1 January.
  const startYear = best.from[0] > best.to[0] && month <= best.to[0] ? year - 1 : year;
  const endYear = best.from[0] > best.to[0] && month >= best.from[0] ? year + 1 : year;
  const newYear = month === 12 ? year + 1 : year;
  return {
    id: `${best.id}-${startYear}`,
    title: best.title.replace('{year}', String(newYear)),
    message: lineFor(best.lines, day),
    theme: best.theme,
    starts_on: `${startYear}-${pad(best.from[0])}-${pad(best.from[1])}`,
    ends_on: `${endYear}-${pad(best.to[0])}-${pad(best.to[1])}`,
  };
}

const THEMES: OccasionTheme[] = ['christmas', 'new_year', 'national', 'eid', 'celebration'];

/** What to celebrate today: a day staff announced comes first, then the built-in calendar. */
export function currentOccasion(day: string, announced: unknown): Occasion | null {
  const list = Array.isArray(announced) ? announced : [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const value = item as Record<string, unknown>;
    if (typeof value.id === 'string' && typeof value.title === 'string' && THEMES.includes(value.theme as OccasionTheme)
      && typeof value.starts_on === 'string' && typeof value.ends_on === 'string'
      && value.starts_on <= day && value.ends_on >= day) {
      return { id: value.id, title: value.title, message: typeof value.message === 'string' && value.message.trim() ? value.message : lineFor(THEME_LINES[value.theme as OccasionTheme], day), theme: value.theme as OccasionTheme, starts_on: value.starts_on, ends_on: value.ends_on };
    }
  }
  return builtInOccasion(day);
}

/**
 * Tiny script for <head>: before the first paint it marks <html data-ribbon="theme"> when a
 * built-in occasion is on today (and the visitor has not closed it), so the greeting ribbon's
 * space is reserved and the page never jumps when it appears.
 */
export const RIBBON_BOOT_SCRIPT = `(function(){try{
if(/^\\/(admin|staff|farmer|e-office)(\\/|$)/.test(location.pathname))return;
var d=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Dar_es_Salaam',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).split('-').map(Number);
var F=${JSON.stringify(FIXED.map(({ id, theme, from, to, rank }) => ({ id, theme, from, to, rank })))};
var k=d[1]*100+d[2],b=null;
for(var i=0;i<F.length;i++){var f=F[i],a=f.from[0]*100+f.from[1],z=f.to[0]*100+f.to[1];var inside=a<=z?(k>=a&&k<=z):(k>=a||k<=z);if(inside&&(!b||f.rank>b.rank))b=f;}
if(!b)return;
var y=b.from[0]>b.to[0]&&d[1]<=b.to[0]?d[0]-1:d[0];
if(sessionStorage.getItem('saplaya.occasion.'+b.id+'-'+y)==='closed')return;
document.documentElement.setAttribute('data-ribbon',b.theme);
}catch(e){}})();`;
