export const colors = {
  green: '#2E7D32',
  greenLight: '#4CAF50',
  yellow: '#FFD54F',
  yellowDeep: '#FFB300',
  white: '#FFFFFF',
  cream: '#F9FBF7',
  ink: '#1B2A1C',
  muted: '#6B7A6C',
  line: '#E3EBE0',
  wood: '#B07A3E',
  woodDark: '#8A5A26',
  bulk: '#007987',
  bulkLight: '#E0F5F7',
  megaBulk: '#6F4E37',
  megaBulkLight: '#F1E8E1',
};

export function volumeTheme(tier: 'retail' | 'wholesale' | 'bulk' | 'mega_bulk') {
  if (tier === 'mega_bulk') {
    return { accent: colors.megaBulk, icon: colors.megaBulk, soft: colors.megaBulkLight, background: '#FAF6F2', surface: colors.white, button: colors.megaBulk, buttonText: colors.white };
  }
  if (tier === 'bulk') {
    return { accent: colors.bulk, icon: colors.bulk, soft: colors.bulkLight, background: '#F1FAFB', surface: colors.white, button: colors.bulk, buttonText: colors.white };
  }
  if (tier === 'wholesale') {
    return { accent: '#8F6B00', icon: '#A87600', soft: '#FFF8D6', background: colors.cream, surface: colors.white, button: colors.yellow, buttonText: colors.ink };
  }
  return { accent: colors.green, icon: colors.green, soft: '#E8F5E9', background: colors.cream, surface: colors.white, button: colors.green, buttonText: colors.white };
}

export type OrderStatus = 'pending' | 'packing' | 'en_route' | 'delivered' | 'cancelled';

export const statusColor: Record<OrderStatus, string> = {
  pending: '#FFB300',
  packing: '#0288D1',
  en_route: '#7B1FA2',
  delivered: '#2E7D32',
  cancelled: '#D32F2F',
};

export const statusLabel: Record<OrderStatus, string> = {
  pending: 'Order received',
  packing: 'Packing your fresh items',
  en_route: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const radius = { sm: 10, md: 16, lg: 24, xl: 32 };

export const glass = {
  backgroundColor: 'rgba(255,255,255,0.86)',
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.92)',
  shadowColor: '#1B4D22',
  shadowOpacity: 0.10,
  shadowRadius: 18,
  shadowOffset: { width: 0, height: 8 },
  elevation: 6,
};

export const glassElevated = {
  ...glass,
  backgroundColor: 'rgba(255,255,255,0.92)',
  shadowOpacity: 0.14,
  shadowRadius: 22,
  shadowOffset: { width: 0, height: 10 },
  elevation: 8,
};

export const glassSoft = {
  backgroundColor: 'rgba(255,255,255,0.72)',
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.82)',
  shadowColor: '#1B4D22',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 5 },
  elevation: 3,
};

export const shadow = {
  shadowColor: '#1B5E20',
  shadowOpacity: 0.12,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 5,
};

export const formatTZS = (n: number) => 'TSh ' + Math.round(n).toLocaleString('en-US');

/** The floating tab bar: its gap from the bottom edge and its height. */
export const TAB_BAR = { bottom: 10, height: 66 };
/** Space a screen keeps free at the bottom so nothing sits under the floating tab bar and its raised Highlights button. */
export const TAB_BAR_CLEARANCE = 112;
