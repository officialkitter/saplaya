import React, { useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { View as MotiView } from 'moti/build/components/view';
import { Icon } from './Icon';
import * as Haptics from '../lib/feel';
import { useReducedMotion } from 'react-native-reanimated';
import { Product, sellerLine } from '../types';
import { useStore } from '../store/StoreContext';
import { colors, radius, volumeTheme } from '../theme';
import { useCurrency } from '../lib/currency';
import { quickAddQuantity, volumeTier } from '../lib/volume';
import { useFly } from '../store/FlyContext';
import ProductImage from './ProductImage';
import { optionLabel, optionSwatches } from '../lib/variants';
import OptionChips from './OptionChips';

function formatQty(qty: number) {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * The same card as on www.saplaya.org: the whole card is the photo, with the category at the
 * top-left and a round basket button at the bottom-right. A tap on the photo slides up the name,
 * price and details; "View details" opens the product page.
 *
 * A family (beans: yellow, green, red...) is one card. Colour dots or short codes (A B C, S M L)
 * along the bottom switch the option: the photo slides to that option's photo and the price
 * changes with it, so each option always shows its own picture and its own price.
 */
export default function ProductCard({ product: lead, options, index, wide, onPress }: {
  product: Product;
  /** Every option of this product's family, the lead included. */
  options?: Product[];
  index: number;
  wide?: boolean;
  onPress: (chosen: Product) => void;
}) {
  const family = options && options.length > 1 ? options : null;
  const [activeId, setActiveId] = useState(lead.id);
  const [direction, setDirection] = useState(1);
  const product = family?.find((option) => option.id === activeId) ?? lead;
  const chips = useMemo(() => (family ? optionSwatches(family) : null), [family]);
  const [revealed, setRevealed] = useState(false);
  const [bump, setBump] = useState<{ key: number; delta: number } | null>(null);
  const buttonRef = useRef<View>(null);
  const reduceMotion = useReducedMotion();
  const { fly } = useFly();
  const { baseMode, priceOf, lines, add, setQty } = useStore();
  const { formatPrice } = useCurrency();
  const qty = lines.find((line) => line.product.id === product.id)?.qty ?? 0;
  const increment = quickAddQuantity(product, qty, baseMode);
  const price = priceOf(product, qty + increment || 1);
  const tierTheme = volumeTheme(volumeTier(product, Math.max(qty, baseMode === 'wholesale' ? product.wholesale_min_qty : 1), baseMode));
  const soldOut = product.stock < 1;
  const fill = product.image_fit === 'fill' && Boolean(product.image_url);
  const minimum = Math.max(1, product.wholesale_min_qty);
  const option = optionLabel(product);
  const wasPrice = baseMode !== 'wholesale' && product.price_before_offer && price !== null && product.price_before_offer > price ? product.price_before_offer : null;
  const pick = (id: string) => {
    if (!family || id === product.id) return;
    const from = family.findIndex((item) => item.id === product.id);
    const to = family.findIndex((item) => item.id === id);
    setDirection(to >= from ? 1 : -1);
    setActiveId(id);
    void Haptics.selectionAsync().catch(() => {});
    const chosen = family[to];
    const chosenPrice = priceOf(chosen, 1);
    AccessibilityInfo.announceForAccessibility(`${optionLabel(chosen) || chosen.name}${chosenPrice === null ? '' : `, ${formatPrice(chosenPrice)} per ${chosen.unit}`}`);
  };

  const addOne = () => {
    if (!increment) return;
    if (!reduceMotion) buttonRef.current?.measureInWindow((x, y, width, height) => fly({ x: x + width / 2, y: y + height / 2 }));
    add(product, increment);
    setBump({ key: Date.now(), delta: increment });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    AccessibilityInfo.announceForAccessibility(`${product.name} added to your basket`);
  };
  const removeOne = () => {
    const next = baseMode === 'wholesale' && qty - 1 < minimum ? 0 : qty - 1;
    setQty(product.id, Math.max(0, Number(next.toFixed(2))));
  };

  return (
    <MotiView
      from={reduceMotion ? { opacity: 1, translateY: 0 } : { opacity: 0, translateY: 18 }}
      animate={{ opacity: 1, translateY: 0 }}
      transition={{ type: 'timing', duration: reduceMotion ? 0 : 380, delay: reduceMotion ? 0 : (index % 6) * 60 }}
      style={styles.wrap}
    >
      <View style={[styles.card, wide && styles.wideCard]}>
        <Pressable
          onPress={() => setRevealed((value) => !value)}
          accessibilityRole="button"
          accessibilityLabel={`${product.name}${price === null ? '' : `, ${formatPrice(price)} per ${product.unit}`}. ${revealed ? 'Hide' : 'Show'} details`}
          accessibilityState={{ expanded: revealed }}
          style={({ pressed }) => [StyleSheet.absoluteFill, pressed && !reduceMotion ? { transform: [{ scale: 0.985 }] } : null]}
        >
          <MotiView
            key={product.id}
            from={family && !reduceMotion ? { opacity: 0, translateX: 36 * direction } : { opacity: 1, translateX: 0 }}
            animate={{ opacity: 1, translateX: 0 }}
            transition={{ type: 'timing', duration: reduceMotion ? 0 : 320 }}
            style={StyleSheet.absoluteFill}
          >
            <ProductImage
              uri={product.image_url}
              name={product.name}
              fit={product.image_fit}
              frame={product.image_frame}
              style={fill ? StyleSheet.absoluteFill : styles.cutout}
              fallbackColor={tierTheme.soft}
              iconColor={tierTheme.icon}
            />
          </MotiView>
          {soldOut && <View style={styles.soldOutShade} />}
        </Pressable>

        {/* Top-left: the category, as on the website. */}
        <View pointerEvents="none" style={[styles.category, family && styles.categoryShort]}>
          <Text numberOfLines={1} style={styles.categoryText}>{product.category}</Text>
        </View>

        {/* Options: the price of the one shown, and dots or short codes to switch. */}
        {family && chips && !revealed && (
          <>
            <MotiView
              key={`price-${product.id}`}
              pointerEvents="none"
              from={reduceMotion ? { opacity: 1, translateY: 0 } : { opacity: 0, translateY: -6 }}
              animate={{ opacity: 1, translateY: 0 }}
              transition={{ type: 'timing', duration: reduceMotion ? 0 : 260 }}
              style={styles.pricePill}
            >
              <Text numberOfLines={1} style={[styles.pricePillText, { color: tierTheme.accent }]}>{price === null ? 'At checkout' : formatPrice(price)}</Text>
              {wasPrice ? <Text numberOfLines={1} style={styles.wasPrice}>{formatPrice(wasPrice)}</Text> : null}
            </MotiView>
            <OptionChips swatches={chips.swatches} heading={chips.heading} activeId={product.id} onPick={pick} narrow={!wide} />
          </>
        )}

        {/* Bottom-right: add to basket, with the quantity already in the basket. */}
        <View style={styles.basketSpot}>
          {qty > 0 && (
            <Pressable
              onPress={removeOne}
              accessibilityRole="button"
              accessibilityLabel={`One less ${product.unit} of ${product.name}`}
              hitSlop={4}
              style={({ pressed }) => [styles.basket, styles.minus, pressed && !reduceMotion && styles.pressed]}
            >
              <Icon name="remove" size={22} color={colors.green} />
            </Pressable>
          )}
          <View>
          <Pressable
            ref={buttonRef}
            hitSlop={4}
            collapsable={false}
            onPress={addOne}
            disabled={!increment}
            accessibilityRole="button"
            accessibilityLabel={soldOut ? `${product.name} is out of stock` : qty > 0 ? `Add more ${product.name}, ${formatQty(qty)} ${product.unit} in basket` : `Add ${product.name} to basket`}
            accessibilityState={{ disabled: !increment }}
            style={({ pressed }) => [styles.basket, qty > 0 ? styles.basketActive : { backgroundColor: tierTheme.button }, !increment && styles.disabled, pressed && !reduceMotion && styles.pressed]}
          >
            <Icon name="basket-outline" size={21} color={qty > 0 ? colors.green : tierTheme.buttonText} />
            {qty > 0 && (
              <View style={styles.badge}><Text style={styles.badgeText}>{formatQty(qty)}</Text></View>
            )}
          </Pressable>
          {bump && (
            <MotiView
              key={bump.key}
              pointerEvents="none"
              from={{ opacity: 1, translateY: 0 }}
              animate={{ opacity: 0, translateY: reduceMotion ? 0 : -34 }}
              transition={{ type: 'timing', duration: 800 }}
              onDidAnimate={(key, finished) => { if (key === 'opacity' && finished) setBump(null); }}
              style={styles.bump}
            >
              <Text style={styles.bumpText}>+{formatQty(bump.delta)}</Text>
            </MotiView>
          )}
          </View>
        </View>

        {/* Details slide up over the photo, leaving the basket button free. */}
        {revealed && (
          <MotiView
            from={reduceMotion ? { opacity: 1, translateY: 0 } : { opacity: 0, translateY: 40 }}
            animate={{ opacity: 1, translateY: 0 }}
            transition={{ type: 'timing', duration: reduceMotion ? 0 : 240 }}
            style={styles.panel}
          >
            <Text numberOfLines={2} style={styles.name}>{product.name}</Text>
            {option ? <Text numberOfLines={1} style={styles.option}>{option}</Text> : null}
            {sellerLine(product.seller) ? <Text numberOfLines={1} style={styles.seller}>{sellerLine(product.seller)}</Text> : null}
            <Text style={[styles.price, { color: tierTheme.accent }]}>
              {price === null ? 'Price at checkout' : formatPrice(price)}
              <Text style={styles.unit}> / {product.unit}</Text>
            </Text>
            {wasPrice ? <Text style={styles.wasLine}>Was {formatPrice(wasPrice)}</Text> : null}
            {baseMode === 'wholesale' && <Text style={[styles.note, { color: tierTheme.accent }]}>Min {product.wholesale_min_qty} {product.unit}</Text>}
            {baseMode === 'mixed' && product.wholesale_price > 0 && product.wholesale_price < product.retail_price && (
              <Text style={[styles.note, { color: '#8F6B00' }]}>Wholesale {formatPrice(product.wholesale_price)}</Text>
            )}
            <Text numberOfLines={2} style={styles.description}>
              Wholesale from {minimum} {product.unit}.{typeof product.farm_distance_km === 'number' ? ` ${product.farm_distance_km.toFixed(1)} km away.` : ''}
            </Text>
            <View style={styles.row}>
              {qty > 0 && (
                <View style={styles.stepper}>
                  <Text accessibilityLiveRegion="polite" style={styles.stepText}>{formatQty(qty)} {product.unit} in basket</Text>
                </View>
              )}
              <Pressable onPress={() => onPress(product)} accessibilityRole="button" accessibilityLabel={`View ${product.name} details`} hitSlop={8} style={styles.details}>
                <Text style={styles.detailsText}>View details</Text>
                <Icon name="arrow-forward" size={13} color={colors.green} />
              </Pressable>
            </View>
          </MotiView>
        )}
      </View>
    </MotiView>
  );
}

const shadow = { shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 4 };

const styles = StyleSheet.create({
  seller: { fontSize: 11.5, fontWeight: '600', color: colors.muted, marginTop: 1 },
  wrap: { flex: 1, padding: 6 },
  card: {
    aspectRatio: 4 / 5,
    borderRadius: radius.lg + 4,
    backgroundColor: colors.white,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.06)',
    shadowColor: '#1B5E20', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 3,
  },
  wideCard: { aspectRatio: 8 / 5 },
  cutout: { position: 'absolute', left: 12, right: 12, top: 44, bottom: 56 },
  soldOutShade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.45)' },
  category: { position: 'absolute', left: 10, top: 10, maxWidth: '70%', borderRadius: 999, backgroundColor: 'rgba(255,213,79,0.96)', paddingHorizontal: 11, paddingVertical: 5, ...shadow },
  categoryShort: { maxWidth: '42%' },
  categoryText: { fontSize: 11, fontWeight: '800', color: colors.ink },
  basketSpot: { position: 'absolute', right: 10, bottom: 10, zIndex: 3, flexDirection: 'row', alignItems: 'center', gap: 8 },
  minus: { backgroundColor: colors.white },
  basket: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', ...shadow },
  basketActive: { backgroundColor: colors.white, borderWidth: 2, borderColor: colors.green },
  badge: { position: 'absolute', right: -5, top: -5, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: colors.yellow, borderWidth: 2, borderColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 10, fontWeight: '800', color: colors.ink },
  bump: { position: 'absolute', top: -26, alignSelf: 'center', borderRadius: 999, backgroundColor: colors.green, paddingHorizontal: 8, paddingVertical: 2 },
  bumpText: { fontSize: 11, fontWeight: '800', color: colors.white },
  disabled: { opacity: 0.5 },
  pressed: { transform: [{ scale: 0.92 }] },
  panel: { position: 'absolute', left: 8, right: 8, bottom: 8, zIndex: 2, borderRadius: radius.md + 2, backgroundColor: 'rgba(255,255,255,0.97)', padding: 10, paddingBottom: 64, ...shadow },
  name: { fontSize: 15, fontWeight: '800', color: colors.ink, lineHeight: 19 },
  option: { marginTop: 1, fontSize: 11, fontWeight: '700', color: colors.muted },
  price: { marginTop: 3, fontSize: 16, fontWeight: '800' },
  unit: { fontSize: 11, fontWeight: '600', color: colors.muted },
  note: { marginTop: 2, fontSize: 11, fontWeight: '700' },
  description: { marginTop: 3, fontSize: 11, color: colors.muted },
  row: { marginTop: 6, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, borderWidth: 1, borderColor: 'rgba(46,125,50,0.4)', backgroundColor: '#E8F5E9' },
  stepButton: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  stepText: { paddingHorizontal: 10, paddingVertical: 5, textAlign: 'center', fontSize: 11, fontWeight: '800', color: colors.green },
  pricePill: { position: 'absolute', right: 10, top: 10, maxWidth: '58%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.96)', paddingHorizontal: 10, paddingVertical: 4, alignItems: 'flex-end', ...shadow },
  pricePillText: { fontSize: 13, fontWeight: '900' },
  wasPrice: { fontSize: 10, fontWeight: '700', color: colors.muted, textDecorationLine: 'line-through' },
  wasLine: { fontSize: 11, fontWeight: '700', color: colors.muted, textDecorationLine: 'line-through' },
  details: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 3 },
  detailsText: { fontSize: 12, fontWeight: '800', color: colors.green },
});
