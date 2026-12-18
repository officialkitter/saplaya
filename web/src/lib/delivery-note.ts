/** Quick notes a shopper can tap for the rider; their own words can be added after them. */
export const DELIVERY_MEMOS = ['Call me when you arrive', 'Leave it at the gate', 'Ring the bell', 'Handle with extra care', 'Hand it to me only'] as const;

/** The API accepts up to 300 characters. */
export const DELIVERY_NOTE_MAX = 300;

/** "Call me when you arrive. Blue gate" from the tapped notes and the shopper's own text. */
export function buildDeliveryNote(memos: readonly string[], text: string) {
  return [...memos, text.trim().replace(/\s+/g, ' ')]
    .filter(Boolean)
    .join('. ')
    .slice(0, DELIVERY_NOTE_MAX);
}
