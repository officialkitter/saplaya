import React, { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { View as MotiView } from 'moti/build/components/view';
import { Icon } from '../components/Icon';
import { useStore } from '../store/StoreContext';
import { colors, glassElevated, radius, shadow, TAB_BAR_CLEARANCE, volumeTheme } from '../theme';
import { basketTiers, unlockedVolumeTier, volumeTierLabel } from '../lib/volume';
import { useCurrency } from '../lib/currency';
import CelebrationModal from '../components/CelebrationModal';
import AssistantLauncher from '../components/AssistantLauncher';
import type { CartLine } from '../types';
import ProductImage from '../components/ProductImage';
import { MIN_LINE_TOTAL_TZS, PACKAGE_IDS, PACKAGES, optionLabel } from '../lib/variants';

export default function CartScreen({ navigation }: any) {
  const { lines, setQty, setPackage, subtotal, linePrice, tierOf, mode, baseMode } = useStore();
  const { formatPrice } = useCurrency();
  const [unlocked, setUnlocked] = useState<{ name: string; tier: 'bulk' | 'mega_bulk' } | null>(null);
  const activeTier = lines.reduce<'retail' | 'wholesale' | 'bulk' | 'mega_bulk'>((highest, line) => {
    const tier = tierOf(line.product, line.qty);
    const rank = { retail: 0, wholesale: 1, bulk: 2, mega_bulk: 3 };
    return rank[tier] > rank[highest] ? tier : highest;
  }, mode);
  const tierTheme = volumeTheme(activeTier);
  const tiers = basketTiers(lines);
  const mixed = tiers.length > 1;

  const updateQuantity = (line: CartLine, qty: number) => {
    const tier = unlockedVolumeTier(line.product, line.qty, qty, baseMode);
    if (tier) setUnlocked({ name: line.product.name, tier });
    setQty(line.product.id, qty);
  };

  const openAssistant = () => navigation.getParent('RootStack')?.navigate('Assistant');

  const openCheckout = () => {
    const rootNavigation = navigation.getParent('RootStack');
    if (!rootNavigation) {
      console.error('Could not find the root navigator to open checkout.');
      return;
    }
    rootNavigation.navigate('Checkout');
  };

  if (lines.length === 0) {
    return (
      <SafeAreaView style={[styles.root, styles.empty, { backgroundColor: tierTheme.background }]}>
        <MotiView from={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring' }}>
          <Icon name="basket-outline" size={96} color={tierTheme.icon} />
        </MotiView>
        <Text style={styles.emptyTitle}>Your basket is empty</Text>
        <Text style={styles.emptySub}>Pick something fresh from the shop.</Text>
        <Pressable style={[styles.cta, { backgroundColor: tierTheme.button }]} onPress={() => navigation.navigate('Home')}>
          <Text style={[styles.ctaText, { color: tierTheme.buttonText }]}>Start shopping</Text>
        </Pressable>
        <AssistantLauncher onPress={openAssistant} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: tierTheme.background }]} edges={['top']}>
      <Text style={[styles.h1, { color: tierTheme.accent }]}>{mixed ? 'Mixed basket' : activeTier === 'mega_bulk' ? 'Mega-bulk basket' : activeTier === 'bulk' ? 'Bulk basket' : 'Your basket'}</Text>
      {mixed && (
        <View style={styles.tierRow} accessibilityLabel={`Mixed basket: ${tiers.map(volumeTierLabel).join(', ')}. Each item is priced at its own quantity.`}>
          {tiers.map((tier) => {
            const look = volumeTheme(tier);
            return <Text key={tier} style={[styles.tierChip, { color: look.accent, backgroundColor: look.soft }]}>{volumeTierLabel(tier)}</Text>;
          })}
        </View>
      )}
      <Text style={styles.count}>{lines.length} item{lines.length === 1 ? '' : 's'} · priced at today's market</Text>
      <FlatList
        data={lines}
        keyExtractor={(l) => l.product.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: TAB_BAR_CLEARANCE + 120 }}
        renderItem={({ item, index }) => {
          const unit = linePrice(item);
          const total = unit === null ? null : Math.round(unit * item.qty);
          const lineTier = tierOf(item.product, item.qty);
          return (
            <View style={[styles.line, index === 0 && styles.lineFirst, index === lines.length - 1 && styles.lineLast, index > 0 && styles.lineDivider]}>
              <ProductImage
                uri={item.product.image_url}
                name={item.product.name}
                style={styles.thumb}
                fallbackColor={tierTheme.soft}
                iconColor={tierTheme.icon}
                iconSize={22}
              />
              <View style={styles.lineBody}>
                <View style={styles.lineTop}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.name} numberOfLines={2}>{item.product.name}</Text>
                    <Text style={styles.option} numberOfLines={1}>
                      {[optionLabel(item.product), unit === null ? null : `${formatPrice(unit)} / ${item.product.unit}`].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Text style={styles.lineTotal}>{total === null ? 'At checkout' : formatPrice(total)}</Text>
                </View>
                {(item.product.package_prices?.classic || item.product.package_prices?.premium) ? (
                  <View style={styles.packages} accessibilityRole="radiogroup" accessibilityLabel={`Packaging for ${item.product.name}`}>
                    {PACKAGE_IDS.filter((id) => id === 'essential' || item.product.package_prices?.[id]).map((id) => {
                      const active = (item.pkg ?? 'essential') === id;
                      const look = PACKAGES[id];
                      return (
                        <Pressable
                          key={id}
                          onPress={() => setPackage(item.product.id, id)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          style={[styles.package, active && { backgroundColor: id === 'essential' ? colors.white : look.color, borderColor: id === 'essential' ? colors.green : look.color }]}
                        >
                          <Text style={[styles.packageText, active && { color: look.ink }]}>{look.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
                {total !== null && total < MIN_LINE_TOTAL_TZS
                  ? <Text style={styles.short}>Add {formatPrice(MIN_LINE_TOTAL_TZS - total)} more to include this item</Text>
                  : null}
                <View style={styles.controls}>
                  <View style={styles.stepper}>
                    <Pressable onPress={() => updateQuantity(item, item.qty - 1)} style={({ pressed }) => [styles.sBtn, pressed && styles.sBtnPressed]} accessibilityLabel={`Decrease ${item.product.name} quantity`}><Icon name="remove" size={18} color={colors.ink} /></Pressable>
                    <QuantityInput qty={item.qty} onChange={(qty) => updateQuantity(item, qty)} />
                    <Pressable onPress={() => updateQuantity(item, item.qty + 1)} style={({ pressed }) => [styles.sBtn, pressed && styles.sBtnPressed]} accessibilityLabel={`Increase ${item.product.name} quantity`}><Icon name="add" size={18} color={colors.ink} /></Pressable>
                  </View>
                  {lineTier !== 'retail' && <Text style={[styles.tierLabel, { color: volumeTheme(lineTier).accent }]}>{volumeTierLabel(lineTier)}</Text>}
                  <Pressable
                    onPress={() => setQty(item.product.id, 0)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${item.product.name} from the basket`}
                    hitSlop={6}
                    style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.remove, (pressed || hovered) && styles.removeActive]}
                  >
                    {({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => <Text style={[styles.removeText, (pressed || hovered) && styles.removeTextActive]}>Remove</Text>}
                  </Pressable>
                </View>
              </View>
            </View>
          );
        }}
        ListFooterComponent={
          <View style={styles.summary}>
            <Text style={styles.summaryTitle}>Summary</Text>
            <Row label={`Items (${lines.length})`} value={subtotal === null ? 'Confirmed at checkout' : formatPrice(subtotal)} />
            <Row label="Delivery" value="At checkout" />
            <View style={styles.rule} />
            <Row label="Estimated total" value={subtotal === null ? 'At checkout' : formatPrice(subtotal)} accent />
            <Text style={styles.dist}>Farm availability, delivery distance and fees are confirmed at checkout.</Text>
          </View>
        }
      />
      <View style={[styles.bar, glassElevated]}>
        <View style={styles.totalBlock}>
          <Text style={styles.totalLabel}>Estimate</Text>
          <Text style={[styles.total, { color: tierTheme.accent }]}>{subtotal === null ? 'At checkout' : formatPrice(subtotal)}</Text>
        </View>
        <CelebrationModal
          visible={unlocked !== null}
          volumeTier={unlocked?.tier}
          title={`Congratulations! ${unlocked?.tier === 'mega_bulk' ? 'Mega-bulk' : 'Bulk'} unlocked`}
          message={`${unlocked?.name ?? 'Your item'} now qualifies for ${unlocked?.tier === 'mega_bulk' ? 'mega-bulk' : 'bulk'} pricing.`}
          detail="The price applies to this product and quantity in your basket."
          buttonLabel="Back to basket"
          onClose={() => setUnlocked(null)}
        />
        <Pressable style={[styles.cta, { flex: 1, marginLeft: 12, backgroundColor: tierTheme.button }]} onPress={openCheckout} accessibilityRole="button">
          <Text numberOfLines={2} style={[styles.ctaText, { color: tierTheme.buttonText }]}>Checkout</Text>
        </Pressable>
      </View>
      <AssistantLauncher onPress={openAssistant} bottom={TAB_BAR_CLEARANCE + 104} />
    </SafeAreaView>
  );
}

function QuantityInput({ qty, onChange }: { qty: number; onChange: (qty: number) => void }) {
  const [value, setValue] = useState(String(qty));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setValue(String(qty));
  }, [qty, editing]);

  return (
    <TextInput
      value={value}
      // Saved when typing ends, so clearing the box to type a new number never empties the line.
      onChangeText={(text) => setValue(text.replace(',', '.').replace(/[^\d.]/g, ''))}
      selectTextOnFocus
      returnKeyType="done"
      onFocus={() => setEditing(true)}
      onEndEditing={() => {
        const parsed = Number(value);
        const next = value.trim() && Number.isFinite(parsed) && parsed > 0 ? Math.min(10000, parsed) : qty;
        setValue(String(next));
        if (next !== qty) onChange(next);
        setEditing(false);
      }}
      keyboardType="decimal-pad"
      accessibilityLabel="Enter basket quantity"
      style={styles.qtyInput}
    />
  );
}

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowL}>{label}</Text>
      <Text style={[styles.rowV, accent && { color: colors.green }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tierRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 20, marginTop: 6 },
  tierChip: { overflow: 'hidden', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4, fontSize: 13, fontWeight: '800' },
  packages: { flexDirection: 'row', gap: 6, marginTop: 6 },
  package: { minHeight: 30, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 15, borderWidth: 1.5, borderColor: colors.line, backgroundColor: 'rgba(255,255,255,0.7)' },
  packageText: { fontSize: 12, fontWeight: '800', color: colors.muted },
  root: { flex: 1, backgroundColor: colors.cream },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 30 },
  emptyTitle: { fontSize: 24, fontWeight: '900', color: colors.ink, marginTop: 14 },
  emptySub: { color: colors.muted, marginTop: 4, marginBottom: 22 },
  h1: { fontSize: 30, fontWeight: '900', color: colors.green, marginHorizontal: 20, marginTop: 8 },
  count: { marginHorizontal: 20, marginTop: 2, color: colors.muted, fontSize: 14, fontWeight: '600' },
  // One paper card for the whole list, rows split by hairlines: a classic receipt.
  line: { flexDirection: 'row', backgroundColor: colors.white, paddingHorizontal: 14, paddingVertical: 14, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(19,32,26,0.12)' },
  lineFirst: { borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, borderTopWidth: StyleSheet.hairlineWidth },
  lineLast: { borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md, borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 14, ...shadow },
  lineDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(19,32,26,0.1)' },
  lineBody: { flex: 1, marginLeft: 12, minWidth: 0 },
  lineTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  lineTotal: { fontSize: 16, fontWeight: '900', color: colors.ink, textAlign: 'right' },
  thumb: { width: 72, height: 72, borderRadius: 14, backgroundColor: colors.line },
  name: { fontSize: 16, fontWeight: '800', color: colors.ink, lineHeight: 20 },
  option: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: 2 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  summaryTitle: { fontSize: 17, fontWeight: '900', color: colors.ink, marginBottom: 4 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(19,32,26,0.18)', marginVertical: 6 },
  short: { fontSize: 12, fontWeight: '800', color: '#8A6D00', backgroundColor: '#FFF8E1', alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, marginTop: 2 },
  price: { fontSize: 16, fontWeight: '800', color: colors.green, marginTop: 2 },
  tierLabel: { color: colors.green, fontWeight: '800', fontSize: 12, marginTop: 3 },
  bulkTier: { color: colors.bulk },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, borderWidth: 1, borderColor: 'rgba(19,32,26,0.16)', backgroundColor: '#FAF8F1' },
  sBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  sBtnPressed: { backgroundColor: 'rgba(46,125,50,0.12)' },
  qtyInput: { width: 46, flexShrink: 1, minWidth: 0, textAlign: 'center', fontWeight: '900', fontSize: 15, color: colors.ink, paddingVertical: 4 },
  // Quiet until touched, then red: no bin icon.
  remove: { marginLeft: 'auto', minHeight: 36, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: 'rgba(19,32,26,0.14)' },
  removeActive: { backgroundColor: '#C62828', borderColor: '#C62828' },
  removeText: { color: colors.muted, fontSize: 13, fontWeight: '800' },
  removeTextActive: { color: colors.white },
  summary: { backgroundColor: colors.white, borderRadius: radius.md, padding: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(19,32,26,0.12)' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 6 },
  rowL: { flex: 1, color: colors.muted, fontSize: 15 },
  rowV: { flexShrink: 1, fontWeight: '800', color: colors.ink, fontSize: 15, textAlign: 'right' },
  dist: { marginTop: 6, color: colors.muted, fontSize: 12 },
  // Sits just above the floating tab bar, as a card of its own.
  bar: { position: 'absolute', left: 10, right: 10, bottom: TAB_BAR_CLEARANCE, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.white, borderRadius: radius.lg, ...shadow },
  totalBlock: { flexShrink: 1, minWidth: 0 },
  totalLabel: { color: colors.muted, fontSize: 13 },
  total: { flexShrink: 1, fontSize: 20, fontWeight: '900', color: colors.ink },
  cta: { minHeight: 58, borderRadius: radius.lg, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  disabled: { opacity: 0.65 },
  ctaText: { flexShrink: 1, color: colors.white, fontSize: 15, fontWeight: '900', lineHeight: 19, textAlign: 'center' },
});
