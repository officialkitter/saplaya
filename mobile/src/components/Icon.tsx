import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import {
  Apple, ArrowLeft, ArrowRight, ArrowUp, Bike, Calendar, Camera, Check, CheckCheck, ChevronDown, ChevronRight,
  ChevronUp, Circle, CircleCheck, CircleChevronRight, CircleDot, CircleEllipsis, CircleHelp, CircleX, ClipboardList,
  CloudDownload, CloudOff, Clock, CreditCard, DoorOpen, Ear, EarOff, ExternalLink, Eye, EyeOff, Flame, Gem, Gift,
  House, Images, Info, Layers, Leaf, Library, Link, LocateFixed, Lock, LogIn, LogOut, Mail, MailOpen, MapPin,
  MapPinHouse, Mic, Minus, Moon, Navigation, Package, PartyPopper, PenLine, Phone, Plus, Radio, Receipt, Search,
  Settings, ShieldCheck, ShoppingBag, ShoppingBasket, ShoppingCart, SlidersHorizontal, Smartphone, Square, SquareCheck,
  Star, Store, Square as StopSquare, TreePine, Truck, Type, User, Users, UtensilsCrossed, Volume2, VolumeX, Wallet,
  Wheat, Activity, Heart, X, Zap, LayoutGrid, CirclePlay, Atom, Award, Van, Package2, FileText, CircleUser, Share2, Carrot, Cherry, Milk, Droplet, Flower2, Bean, Egg, Fish, Drumstick, Coffee, ArrowUpDown, Citrus, Sprout, Cookie, TicketPercent,
  type LucideIcon,
} from 'lucide-react-native';
import { NavIcon } from './NavIcon';

/** The Saplaya oil bottle, for cooking oil and pantry goods. */
const OilBottle = (({ size, color, strokeWidth }: { size?: number; color?: string; strokeWidth?: number }) => (
  <NavIcon name="pantry" size={size} color={color ?? '#13201A'} strokeWidth={strokeWidth ? Math.min(strokeWidth, 2) : 1.9} />
)) as unknown as LucideIcon;

/**
 * One icon set for the app, the same lucide drawings the website uses.
 * Names stay the ones the screens already use, so a screen only swaps its import.
 */
const MAP = {
  add: Plus,
  'arrow-up-down': ArrowUpDown,
  bean: Bean,
  carrot: Carrot,
  cherry: Cherry,
  citrus: Citrus,
  coffee: Coffee,
  cookie: Cookie,
  droplet: Droplet,
  'oil-bottle': OilBottle,
  drumstick: Drumstick,
  egg: Egg,
  fish: Fish,
  flower: Flower2,
  milk: Milk,
  sprout: Sprout,
  'arrow-back': ArrowLeft,
  'arrow-forward': ArrowRight,
  'arrow-up': ArrowUp,
  barley: Wheat,
  basket: ShoppingBasket,
  'basket-outline': ShoppingBasket,
  bicycle: Bike,
  'bicycle-outline': Bike,
  'calendar-outline': Calendar,
  call: Phone,
  camera: Camera,
  'camera-outline': Camera,
  'bag-handle-outline': ShoppingBag,
  'card-outline': CreditCard,
  cart: ShoppingCart,
  'cash-outline': Wallet,
  checkbox: SquareCheck,
  checkmark: Check,
  'checkmark-circle': CircleCheck,
  'checkmark-done-circle': CheckCheck,
  'chevron-down': ChevronDown,
  'chevron-forward': ChevronRight,
  'chevron-forward-circle-outline': CircleChevronRight,
  'chevron-up': ChevronUp,
  'clipboard-text': ClipboardList,
  close: X,
  'close-circle': CircleX,
  'cloud-download-outline': CloudDownload,
  'cloud-offline-outline': CloudOff,
  'create-outline': PenLine,
  'cube-outline': Package,
  diamond: Gem,
  'document-text-outline': FileText,
  'diamond-outline': Gem,
  'door-open': DoorOpen,
  ear: Ear,
  'ear-outline': EarOff,
  'ellipse-outline': Circle,
  'ellipsis-horizontal-circle-outline': CircleEllipsis,
  'eye-off-outline': EyeOff,
  'eye-outline': Eye,
  flame: Flame,
  'flash-outline': Zap,
  gift: Gift,
  'grid-outline': LayoutGrid,
  heart: Heart,
  help: CircleHelp,
  'help-circle-outline': CircleHelp,
  home: House,
  'home-map-marker': MapPinHouse,
  'home-outline': House,
  images: Images,
  'information-circle-outline': Info,
  layers: Layers,
  'layers-triple': Layers,
  'leaf-outline': Leaf,
  library: Library,
  link: Link,
  'locate-outline': LocateFixed,
  'pricetag-outline': TicketPercent,
  location: MapPin,
  'location-outline': MapPin,
  'lock-closed-outline': Lock,
  'log-in-outline': LogIn,
  'log-out-outline': LogOut,
  'logo-apple': Apple,
  mail: Mail,
  'mail-outline': Mail,
  'mail-unread-outline': MailOpen,
  mic: Mic,
  'mic-outline': Mic,
  'moon-waxing-crescent': Moon,
  navigate: Navigation,
  'navigate-circle': Navigation,
  'navigate-circle-outline': Navigation,
  'open-outline': ExternalLink,
  options: SlidersHorizontal,
  'package-variant-closed': Package2,
  'party-popper': PartyPopper,
  people: Users,
  'people-outline': Users,
  'person-circle-outline': CircleUser,
  person: User,
  'person-outline': User,
  'phone-portrait-outline': Smartphone,
  'pine-tree': TreePine,
  'play-circle-outline': CirclePlay,
  'pulse-outline': Activity,
  radio: Radio,
  'radio-button-off': Circle,
  'radio-button-on': CircleDot,
  react: Atom,
  'receipt-outline': Receipt,
  remove: Minus,
  restaurant: UtensilsCrossed,
  ribbon: Award,
  'ribbon-outline': Award,
  search: Search,
  'share-social-outline': Share2,
  'settings-outline': Settings,
  'shield-checkmark': ShieldCheck,
  'shield-checkmark-outline': ShieldCheck,
  shopping: ShoppingBag,
  'square-outline': Square,
  star: Star,
  'star-outline': Star,
  stop: StopSquare,
  storefront: Store,
  'storefront-outline': Store,
  text: Type,
  'time-outline': Clock,
  'truck-fast': Truck,
  'van-utility': Van,
  'volume-high': Volume2,
  'volume-mute': VolumeX,
  wallet: Wallet,
  'wallet-outline': Wallet,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof MAP;

/** Names drawn solid, as the old filled glyphs were. */
const SOLID = new Set<string>(['star', 'heart']);

export function Icon({ name, size = 22, color = '#13201A', style, strokeWidth }: {
  name: IconName | (string & {});
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
  strokeWidth?: number;
}) {
  const Drawing = (MAP as Record<string, LucideIcon>)[name] ?? Circle;
  const solid = SOLID.has(name);
  return (
    <Drawing
      size={size}
      color={color}
      strokeWidth={strokeWidth ?? (size <= 16 ? 2.4 : 2)}
      fill={solid ? color : 'none'}
      style={style as never}
    />
  );
}
