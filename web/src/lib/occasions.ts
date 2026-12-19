/**
 * Holidays and special days the site celebrates. Fixed-date Tanzanian holidays and the festive
 * season are built in; days whose dates are announced each year (Eid, Easter, Maulid) or special
 * days of our own come from staff through the API.
 */
export type OccasionTheme = 'christmas' | 'new_year' | 'national' | 'eid' | 'celebration';
export type Occasion = { id: string; title: string; message: string; theme: OccasionTheme; starts_on: string; ends_on: string };

type Fixed = { id: string; title: string; message: string; theme: OccasionTheme; from: [number, number]; to: [number, number]; rank: number };

/** Month and day (1-based). A higher rank wins when two overlap: a holiday beats a season. */
const FIXED: Fixed[] = [
  { id: 'new-year', title: 'Happy New Year', message: 'Wishing you a healthy and plentiful year ahead.', theme: 'new_year', from: [12, 31], to: [1, 2], rank: 3 },
  { id: 'zanzibar-revolution', title: 'Zanzibar Revolution Day', message: 'Celebrating Zanzibar Revolution Day with you.', theme: 'national', from: [1, 12], to: [1, 12], rank: 2 },
  { id: 'karume', title: 'Karume Day', message: 'Remembering Sheikh Abeid Amani Karume.', theme: 'national', from: [4, 7], to: [4, 7], rank: 2 },
  { id: 'union', title: 'Union Day', message: 'Happy Union Day, Tanzania.', theme: 'national', from: [4, 26], to: [4, 26], rank: 2 },
  { id: 'labour', title: 'Workers’ Day', message: 'Thank you to everyone who grows, packs and delivers our food.', theme: 'celebration', from: [5, 1], to: [5, 1], rank: 2 },
  { id: 'saba-saba', title: 'Saba Saba', message: 'Happy Saba Saba.', theme: 'national', from: [7, 7], to: [7, 7], rank: 2 },
  { id: 'nane-nane', title: 'Nane Nane, Farmers’ Day', message: 'Celebrating the farmers who feed Tanzania.', theme: 'national', from: [8, 1], to: [8, 8], rank: 2 },
  { id: 'nyerere', title: 'Nyerere Day', message: 'Remembering Mwalimu Julius Nyerere.', theme: 'national', from: [10, 14], to: [10, 14], rank: 2 },
  { id: 'independence', title: 'Independence Day', message: 'Happy Independence Day, Tanzania.', theme: 'national', from: [12, 9], to: [12, 9], rank: 2 },
  { id: 'christmas', title: 'Merry Christmas', message: 'Season’s greetings from all of us at Saplaya. Fresh food for your festive table.', theme: 'christmas', from: [12, 1], to: [12, 26], rank: 1 },
];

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
    title: best.theme === 'new_year' ? `Happy New Year ${newYear}` : best.title,
    message: best.message,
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
      return { id: value.id, title: value.title, message: typeof value.message === 'string' ? value.message : '', theme: value.theme as OccasionTheme, starts_on: value.starts_on, ends_on: value.ends_on };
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
