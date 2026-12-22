/**
 * The eOffice tutor: what each kind of job does through the day, short lessons on doing it in the
 * office, and the paperwork each job needs. Content only: it works offline.
 */
import { AREAS, type Area, type JobProfile } from './job';

export type Moment = 'start' | 'during' | 'end';
export const MOMENTS: { value: Moment; label: string; from: number }[] = [
  { value: 'start', label: 'Start of the day', from: 0 },
  { value: 'during', label: 'During the day', from: 11 },
  { value: 'end', label: 'End of the day', from: 16 },
];
/** Which part of the day it is in Tanzania. */
export function momentNow(date = new Date()): Moment {
  const hour = (date.getUTCHours() + 3) % 24;
  return hour >= 16 ? 'end' : hour >= 11 ? 'during' : 'start';
}

type Guide = { routine: Record<Moment, string[]>; lessons: { title: string; steps: string[] }[]; tips: string[] };

export const GUIDES: Record<Area, Guide> = {
  sales: {
    routine: {
      start: ['Open Quotes and answer every customer still waiting from yesterday', 'Check new website and app orders in the bell', 'Note today\'s promo codes or offers so you can tell callers'],
      during: ['Turn each call or WhatsApp message into a quotation in Intake', 'Confirm the delivery location with the customer before accepting', 'Follow up quotations sent more than two hours ago'],
      end: ['Mark accepted orders so the market team sees them for the next run', 'Write a note for any customer you promised to call back', 'Prepare your daily report'],
    },
    lessons: [
      { title: 'Taking an order by phone or WhatsApp', steps: ['Open Intake and paste or type the customer\'s message', 'Check every line: product, option, quantity', 'Add the customer\'s name, phone and delivery area', 'Send the quotation and tell the customer the total and delivery time'] },
      { title: 'When a customer complains', steps: ['Listen and write down exactly what went wrong', 'Check the order in Quotes to see its history', 'Offer what the office allows and write an Issue note', 'Tell your supervisor the same day if you could not solve it'] },
    ],
    tips: ['Repeat the order back to the customer before sending the quotation.', 'A quick answer wins more orders than a perfect one hours later.', 'Always confirm the delivery area: it decides the fee and the rider.'],
  },
  store: {
    routine: {
      start: ['Count the cash float and write it down', 'Check prices on the shelves match the Store screen', 'Note any stock that looks low or damaged'],
      during: ['Ring every sale through Store, even small ones', 'Record cash in and cash out as it happens', 'Keep the counter clean and the produce turned'],
      end: ['Count the cash and compare it with Store sales', 'Record wastage and stock received', 'Prepare your daily report with the cash count'],
    },
    lessons: [
      { title: 'Recording a store sale', steps: ['Open Store and tap the products sold', 'Check the quantities and the payment method', 'Take payment and save the sale', 'Give the customer a receipt if they ask'] },
      { title: 'Closing the till', steps: ['Count the cash in the drawer', 'Compare with store sales and cash in or out for the day', 'Write any difference as an Issue note with the reason', 'Hand the cash over as your supervisor directs'] },
    ],
    tips: ['Never leave a sale unrecorded: the books only balance if every sale is in.', 'Write differences down straight away; they are easier to explain the same day.'],
  },
  market: {
    routine: {
      start: ['Open Market and check today\'s run list before leaving', 'Note the price range you expect for the main items', 'Carry enough cash or mobile money for the run'],
      during: ['Enter the real price for each item as you buy it', 'Tick each item bought so dispatch can plan', 'Ask for approval before buying above the allowed price'],
      end: ['Close the run and hand over the goods for packing', 'Write a note on prices that moved and suppliers you used', 'Prepare your daily report'],
    },
    lessons: [
      { title: 'A market run', steps: ['Open the run in Market', 'Buy item by item, entering the price paid', 'If a price is far above the expected one, ask for approval', 'Tick items bought and close the run when done'] },
    ],
    tips: ['Prices you enter teach the office what the market costs: enter them honestly and at once.', 'Good suppliers are worth a note: name, stall and what they sell well.'],
  },
  dispatch: {
    routine: {
      start: ['Check the vehicle, fuel and phone charge', 'Open Dispatch and read today\'s deliveries in order', 'Call the first customers to confirm they are in'],
      during: ['Mark each order on the road and delivered as it happens', 'Collect cash on delivery and record it', 'Call the office at once if a customer cannot be reached'],
      end: ['Hand over cash collected and any returned goods', 'Write a note for failed deliveries and why', 'Prepare your daily report'],
    },
    lessons: [
      { title: 'Delivering an order', steps: ['Open the order in Dispatch and use the map pin', 'Call the customer when you are close', 'Hand over the goods and collect payment if due', 'Mark it delivered before leaving'] },
    ],
    tips: ['A call ten minutes before arriving saves waiting at the gate.', 'Keep cash from deliveries separate and count it before handing over.'],
  },
  finance: {
    routine: {
      start: ['Open Ledger and check yesterday balanced', 'List payments due today, in and out', 'Check the audit trail for anything unusual'],
      during: ['Record money in and out as it happens', 'Match mobile money and bank messages to orders', 'Ask for receipts for every expense'],
      end: ['Balance the day and explain any difference', 'Export the day if your supervisor needs it', 'Prepare your daily report'],
    },
    lessons: [
      { title: 'Balancing the day', steps: ['Open Ledger for today', 'Compare money in with store sales, deliveries and payments', 'Compare money out with expenses and market runs', 'Write any difference as an Issue note'] },
    ],
    tips: ['An expense without a receipt is a question waiting to be asked.', 'Small differences grow if they are left for tomorrow.'],
  },
  management: {
    routine: {
      start: ['Read yesterday\'s team notes and reports', 'Check Today for orders due and the market runs', 'Agree the day\'s priorities with the team'],
      during: ['Approve market prices and quotations waiting for you', 'Help with problems raised in Issue notes', 'Watch the numbers on Today and Week'],
      end: ['Read the team\'s notes for the day', 'Record decisions you made', 'Prepare your daily report, and your weekly report on Saturday'],
    },
    lessons: [
      { title: 'Reading the team\'s day', steps: ['Open My work and show Team notes', 'Look first at Issues and help needed', 'Reply to people directly and write a note on what you decided'] },
      { title: 'Weekly and monthly reports', steps: ['In My work, choose Week or Month under Reports', 'Prepare the report and read the numbers day by day', 'Add your own notes on what went well and what must change', 'Share it with senior staff'] },
    ],
    tips: ['Praise in public, correct in private.', 'Numbers tell you what happened; your team\'s notes tell you why.'],
  },
  admin: {
    routine: {
      start: ['Check messages and documents waiting', 'List the paperwork due today'],
      during: ['File documents as they arrive', 'Keep customer and supplier details up to date'],
      end: ['Write down anything still waiting', 'Prepare your daily report'],
    },
    lessons: [
      { title: 'Keeping good records', steps: ['Save every document the day it arrives', 'Use clear names: date, who, what', 'Write a note when you hand something on'] },
    ],
    tips: ['A record you can find in a minute is worth ten you cannot.'],
  },
};

/** The checklist for one part of the day: the job's own duties first, then the routine. */
export function checklist(profile: JobProfile, moment: Moment): { id: string; text: string }[] {
  const items: { id: string; text: string }[] = [];
  if (moment === 'during') profile.duties.slice(0, 6).forEach((duty, index) => items.push({ id: `duty-${index}`, text: duty }));
  const areas = profile.areas.length ? profile.areas : (['admin'] as Area[]);
  for (const area of areas.slice(0, 2)) GUIDES[area].routine[moment].forEach((text, index) => items.push({ id: `${area}-${moment}-${index}`, text }));
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.text) && seen.add(item.text));
}

export function lessonsFor(profile: JobProfile) {
  const areas = profile.areas.length ? profile.areas : (['admin'] as Area[]);
  return areas.flatMap((area) => GUIDES[area].lessons.map((lesson) => ({ ...lesson, area: AREAS[area].label })));
}

/** One tip a day, the same all day, rotating through the job's tips. */
export function tipOfTheDay(profile: JobProfile, day: string) {
  const tips = (profile.areas.length ? profile.areas : (['admin'] as Area[])).flatMap((area) => GUIDES[area].tips);
  const index = [...day].reduce((sum, char) => sum + char.charCodeAt(0), 0) % tips.length;
  return tips[index];
}

// ---------- Paperwork ----------

export type FieldSpec = { key: string; label: string; long?: boolean; type?: 'text' | 'number' | 'date' };
export type PaperSpec = { id: string; title: string; why: string; areas: Area[] | 'all'; fields: FieldSpec[] };

export const PAPERS: PaperSpec[] = [
  { id: 'handover', title: 'Handover note', why: 'When someone takes over your work: a shift, a day off or leave.', areas: 'all', fields: [
    { key: 'to', label: 'Handed over to' }, { key: 'open', label: 'Work still open', long: true }, { key: 'watch', label: 'Things to watch', long: true }, { key: 'contacts', label: 'People to call', long: true }] },
  { id: 'incident', title: 'Incident report', why: 'Anything that went wrong: an accident, loss, damage, theft or a serious complaint.', areas: 'all', fields: [
    { key: 'when', label: 'When it happened' }, { key: 'where', label: 'Where' }, { key: 'what', label: 'What happened', long: true }, { key: 'who', label: 'People involved' }, { key: 'action', label: 'What was done', long: true }, { key: 'cost', label: 'Cost or loss (TZS)', type: 'number' }] },
  { id: 'expense', title: 'Expense claim', why: 'To be paid back for money you spent for work. Attach or keep the receipts.', areas: 'all', fields: [
    { key: 'what', label: 'What was bought or paid for', long: true }, { key: 'amount', label: 'Amount (TZS)', type: 'number' }, { key: 'paid_to', label: 'Paid to' }, { key: 'receipt', label: 'Receipt number or reason there is none' }] },
  { id: 'leave', title: 'Leave request', why: 'To ask for days off.', areas: 'all', fields: [
    { key: 'from', label: 'First day', type: 'date' }, { key: 'to', label: 'Last day', type: 'date' }, { key: 'reason', label: 'Reason', long: true }, { key: 'cover', label: 'Who will cover your work' }] },
  { id: 'complaint', title: 'Customer complaint record', why: 'To record a complaint and how it was settled.', areas: ['sales', 'store', 'dispatch', 'management'], fields: [
    { key: 'customer', label: 'Customer' }, { key: 'order', label: 'Order code' }, { key: 'complaint', label: 'Complaint', long: true }, { key: 'settled', label: 'How it was settled', long: true }] },
  { id: 'stock', title: 'Stock count sheet', why: 'Counting stock at the store: opening, closing or a spot check.', areas: ['store', 'management'], fields: [
    { key: 'items', label: 'Items and quantities (one per line)', long: true }, { key: 'differences', label: 'Differences found', long: true }] },
  { id: 'purchase', title: 'Market purchase record', why: 'What was bought, from whom and at what price, outside a market run.', areas: ['market', 'management'], fields: [
    { key: 'supplier', label: 'Supplier and place' }, { key: 'items', label: 'Items, quantities and prices (one per line)', long: true }, { key: 'total', label: 'Total paid (TZS)', type: 'number' }] },
  { id: 'delivery', title: 'Delivery run sheet', why: 'A record of a delivery round: orders, cash collected and problems.', areas: ['dispatch', 'management'], fields: [
    { key: 'vehicle', label: 'Vehicle' }, { key: 'orders', label: 'Orders delivered (one per line)', long: true }, { key: 'cash', label: 'Cash collected (TZS)', type: 'number' }, { key: 'problems', label: 'Problems', long: true }] },
  { id: 'cash', title: 'Cash count', why: 'Counting cash at the till or after deliveries.', areas: ['store', 'finance', 'dispatch'], fields: [
    { key: 'expected', label: 'Expected (TZS)', type: 'number' }, { key: 'counted', label: 'Counted (TZS)', type: 'number' }, { key: 'explain', label: 'Explanation of any difference', long: true }, { key: 'witness', label: 'Counted with' }] },
  { id: 'minutes', title: 'Meeting minutes', why: 'What a meeting decided and who does what.', areas: ['management', 'admin'], fields: [
    { key: 'present', label: 'Present' }, { key: 'discussed', label: 'Discussed', long: true }, { key: 'decided', label: 'Decided', long: true }, { key: 'actions', label: 'Actions, who and by when', long: true }] },
  { id: 'review', title: 'Staff check-in', why: 'A short talk with a team member about how their work is going.', areas: ['management'], fields: [
    { key: 'person', label: 'Team member' }, { key: 'going_well', label: 'Going well', long: true }, { key: 'improve', label: 'To improve', long: true }, { key: 'support', label: 'Support agreed', long: true }] },
];

export function papersFor(profile: JobProfile) {
  return PAPERS.filter((paper) => paper.areas === 'all' || paper.areas.some((area) => profile.areas.includes(area)));
}

export function paperText(paper: PaperSpec, values: Record<string, string>, who: { name: string; title: string | null; mall: string | null; date: string }) {
  const lines = [`${paper.title.toUpperCase()}`, `Saplaya${who.mall ? ` · ${who.mall}` : ''}`, `By ${who.name}${who.title ? `, ${who.title}` : ''} · ${who.date}`, ''];
  for (const field of paper.fields) {
    const value = (values[field.key] ?? '').trim();
    if (!value) continue;
    const shown = field.type === 'number' && /^\d+$/.test(value) ? Number(value).toLocaleString('en-US') : value;
    lines.push(field.long ? `${field.label}:\n${shown}` : `${field.label}: ${shown}`, '');
  }
  if (paper.id === 'cash' && values.expected && values.counted) {
    const difference = Number(values.counted) - Number(values.expected);
    if (Number.isFinite(difference)) lines.push(`Difference: ${difference === 0 ? 'none' : `${difference > 0 ? 'over' : 'short'} by TZS ${Math.abs(difference).toLocaleString('en-US')}`}`, '');
  }
  lines.push('Signed: ____________________', '', 'Prepared in the Saplaya eOffice.');
  return lines.join('\n').trim();
}
