import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { View as MotiView } from 'moti/build/components/view';
import { Icon } from '../components/Icon';
import * as Haptics from '../lib/feel';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../store/StoreContext';
import { useFly } from '../store/FlyContext';
import { colors, radius, TAB_BAR_CLEARANCE, volumeTheme } from '../theme';
import { PackageId, Product, isGrown, sellerLine } from '../types';
import { useCurrency } from '../lib/currency';
import CelebrationModal from '../components/CelebrationModal';
import { unlockedVolumeTier } from '../lib/volume';
import ProductImage from '../components/ProductImage';
import { fetchFamilyDrawers } from '../lib/api';
import {
  COLOR_SWATCH, PACKAGE_IDS, PACKAGE_LEVEL, PACKAGES, choiceLabel, drawerDimensions, drawerFacts, drawerFor, drawerTitle,
  minimumQty, optionLabel, optionPhotos, optionValue, packageFeatures, packagedPrice,
} from '../lib/variants';

const H = Dimensions.get('window').height;

function harvestedText(iso: string) {
  const hrs = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 3600000));
  return hrs >= 24 ? `Harvested ${Math.round(hrs / 24)} day${hrs >= 48 ? 's' : ''} ago` : `Harvested ${hrs} hours ago`;
}

export default function ProductDetailScreen({ route, navigation }: any) {
  const product: Product = route.params.product;
  const { baseMode, priceOf, tierOf, add, lines } = useStore();
  // The packaging level stays chosen while the shopper switches between options.
  const [pkg, setPkg] = useState<PackageId>(() => lines.find((line) => line.product.id === product.id)?.pkg ?? 'essential');
  const [showDetails, setShowDetails] = useState(false);
  const { formatPrice } = useCurrency();
  const { fly } = useFly();
  const insets = useSafeAreaInsets();

  const minimum = minimumQty(product);
  const minQty = Math.max(baseMode === 'wholesale' ? product.wholesale_min_qty : 1, minimum);
  const [qty, setQty] = useState(minQty);
  const [qtyText, setQtyText] = useState(String(minQty));
  const [drawers, setDrawers] = useState<Product[]>([]);
  const packs = product.variant?.packs ?? [];
  const facts = drawerFacts(product);
  const familyId = product.variant?.family?.id;

  // A different option opens in this same screen: start again from its minimum.
  useEffect(() => {
    setQty(minQty);
    setQtyText(String(minQty));
  }, [product.id, minQty]);

  useEffect(() => {
    if (!familyId) { setDrawers([]); return; }
    let live = true;
    fetchFamilyDrawers(familyId).then((items) => { if (live) setDrawers(items); }).catch(() => { if (live) setDrawers([]); });
    return () => { live = false; };
  }, [familyId]);
  const groups = useMemo(() => drawerDimensions(drawers), [drawers]);
  const photos = useMemo(() => optionPhotos(drawers), [drawers]);
  const hasPackaging = Boolean(product.package_prices?.classic || product.package_prices?.premium);
  const level = hasPackaging ? pkg : 'essential';
  const basePrice = priceOf(product, qty);
  const unitPrice = basePrice === null ? null : packagedPrice(product, basePrice, level);
  const title = drawers.length > 1 ? drawerTitle(product, drawers) : '';

  const open = (next: Product | null) => {
    if (!next || next.id === product.id) return;
    Haptics.selectionAsync().catch(() => {});
    navigation.setParams({ product: next });
  };
  const choosePackage = (id: PackageId) => {
    if (id === pkg) return;
    Haptics.selectionAsync().catch(() => {});
    setPkg(id);
  };
  const tier = tierOf(product, qty);
  const tierTheme = volumeTheme(tier);
  const [pressed, setPressed] = useState(false);
  const [unlocked, setUnlocked] = useState<{ tier: 'bulk' | 'mega_bulk'; inBasket: boolean } | null>(null);
  const btn = useRef<View>(null);

  const updateQuantity = (next: number) => {
    const newTier = unlockedVolumeTier(product, qty, next, baseMode);
    if (newTier) setUnlocked({ tier: newTier, inBasket: false });
    setQty(next);
  };

  const onAdd = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setPressed(true);
    setTimeout(() => setPressed(false), 140);
    btn.current?.measureInWindow((x, y, w, h) => fly({ x: x + w / 2, y: y + h / 2 }));
    const previousQty = lines.find((line) => line.product.id === product.id)?.qty ?? 0;
    const newTier = unlockedVolumeTier(product, previousQty, previousQty + qty, baseMode);
    if (previousQty > 0 && newTier && newTier !== tier) setUnlocked({ tier: newTier, inBasket: true });
    add(product, qty, level);
  };

  return (
    <View style={[styles.root, { backgroundColor: tierTheme.background }]}>
      {/* Product photo */}
      <View style={[styles.hero, styles.heroShort]}>
        {/* The photo follows the chosen option, fading from one to the next. */}
        <MotiView
          key={product.image_url ?? product.id}
          from={{ opacity: 0, scale: 1.04 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: 'timing', duration: 320 }}
          style={StyleSheet.absoluteFill}
        >
          <ProductImage
            uri={product.image_url}
            name={product.name}
            style={StyleSheet.absoluteFill}
            fallbackColor={tierTheme.soft}
            iconColor={tierTheme.icon}
            iconSize={68}
            size={800}
          />
        </MotiView>
        {title ? (
          <View style={[styles.heroBadge, { top: insets.top + 14 }]} pointerEvents="none">
            {(COLOR_SWATCH[product.variant?.color ?? ''] ?? []).map((swatch, index) => <View key={index} style={[styles.dot, { backgroundColor: swatch }]} />)}
            <Text numberOfLines={1} style={styles.heroBadgeText}>{title}</Text>
          </View>
        ) : null}
        {photos.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.thumbs}
            contentContainerStyle={styles.thumbsRow}
            accessibilityLabel="Option photos"
          >
            {photos.map(({ uri, drawer }) => {
              const active = uri === product.image_url;
              return (
                <Pressable
                  key={uri}
                  onPress={() => open(drawer)}
                  accessibilityRole="button"
                  accessibilityLabel={drawerTitle(drawer, drawers)}
                  accessibilityState={{ selected: active }}
                  style={[styles.thumb, active && styles.thumbActive]}
                >
                  <ProductImage uri={uri} name={drawer.name} style={StyleSheet.absoluteFill} fallbackColor={tierTheme.soft} iconColor={tierTheme.icon} iconSize={20} />
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        <Pressable onPress={() => navigation.goBack()} style={[styles.back, { top: insets.top + 8 }]} accessibilityLabel="Back">
          <Icon name="arrow-back" size={24} color={colors.ink} />
        </Pressable>
      </View>

      {/* Product details and quantity controls */}
      <MotiView
        from={{ translateY: H * 0.48 }}
        animate={{ translateY: 0 }}
        transition={{ type: 'spring', damping: 16, stiffness: 120 }}
        style={[styles.sheet, styles.sheetTall, { backgroundColor: tierTheme.surface, borderTopColor: tierTheme.accent, borderTopWidth: tier === 'retail' || tier === 'wholesale' ? 0 : 4, paddingBottom: TAB_BAR_CLEARANCE }]}
      >
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.badge, { backgroundColor: tierTheme.soft }]}>
          <Icon name={product.seller?.channel === 'market' ? 'storefront-outline' : isGrown(product) ? 'barley' : 'package-variant-closed'} size={18} color={tierTheme.icon} />
          <Text numberOfLines={1} style={[styles.badgeText, { color: tierTheme.accent }]}>
            {product.seller?.channel === 'market'
              ? sellerLine(product.seller) ?? 'Sold by a market vendor'
              : isGrown(product) ? `Open-field farm · ${harvestedText(product.harvested_at)}` : 'In stock · ready to deliver'}
          </Text>
        </View>

        <Text numberOfLines={2} style={styles.name}>{product.name}</Text>
        {optionLabel(product) ? (
          <View style={styles.optionRow}>
            {(COLOR_SWATCH[product.variant?.color ?? ''] ?? []).map((swatch, index) => <View key={index} style={[styles.dot, { backgroundColor: swatch }]} />)}
            <Text numberOfLines={1} style={styles.optionLabel}>{optionLabel(product)}</Text>
          </View>
        ) : null}
        <Text style={[styles.price, { color: tierTheme.accent }]}>
          {unitPrice === null ? 'Final price at checkout' : formatPrice(unitPrice)} <Text style={styles.unit}>per {product.unit}</Text>
        </Text>
        <Text style={styles.orderTotal}>
          {unitPrice === null ? 'Total confirmed at checkout' : `Order total · ${formatPrice(unitPrice * qty)}`}
        </Text>
        {(facts || minimum > 0) ? (
          <Text style={styles.facts} numberOfLines={1}>
            {[facts, minimum > 0 ? `Minimum order ${minimum} ${product.unit}` : ''].filter(Boolean).join(' · ')}
          </Text>
        ) : null}

        {product.image_credit ? (
          <Text
            style={styles.credit}
            numberOfLines={1}
            onPress={() => { void Linking.openURL(product.image_credit!.page_url).catch(() => {}); }}
            accessibilityRole="link"
          >
            Photo: {product.image_credit.author || product.image_credit.title || product.image_credit.source}, {product.image_credit.license}
          </Text>
        ) : null}
        {groups.map((group) => (
          <View key={group.key} style={styles.group}>
            <Text style={styles.groupTitle}>{group.label}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel={group.label}>
              {group.values.map((value) => {
                const active = optionValue(product, group.key) === value;
                const swatches = group.key === 'color' ? COLOR_SWATCH[value] ?? [] : [];
                return (
                  <Pressable
                    key={value}
                    onPress={() => open(drawerFor(drawers, product, group.key, value))}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.chip, styles.chipRow, active && { backgroundColor: colors.green, borderColor: colors.green }]}
                  >
                    {swatches.map((swatch, index) => <View key={index} style={[styles.dot, { backgroundColor: swatch }]} />)}
                    <Text numberOfLines={1} style={[styles.chipText, active && { color: colors.white }]}>{choiceLabel(group.key, value)}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ))}

        {packs.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel="Packs">
            {packs.map((pack) => {
              const target = Math.max(pack.qty, minQty);
              const active = qty === target;
              return (
                <Pressable
                  key={pack.label}
                  onPress={() => { updateQuantity(target); setQtyText(String(target)); }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && { backgroundColor: colors.yellow, borderColor: colors.yellow }]}
                >
                  <Text numberOfLines={1} style={styles.chipText}>{pack.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {hasPackaging && (
          <View style={styles.group}>
            <Text style={styles.groupTitle}>Packaging</Text>
            <View style={styles.packages} accessibilityRole="radiogroup">
              {PACKAGE_IDS.map((id) => {
                const look = PACKAGES[id];
                const active = level === id;
                const extra = basePrice === null ? null : packagedPrice(product, basePrice, id) - basePrice;
                const available = id === 'essential' || Boolean(product.package_prices?.[id]);
                return (
                  <Pressable
                    key={id}
                    disabled={!available}
                    onPress={() => choosePackage(id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active, disabled: !available }}
                    accessibilityLabel={`${look.label} packaging, ${look.tagline}`}
                    style={[
                      styles.package,
                      { backgroundColor: active ? look.color : look.soft, borderColor: active ? (id === 'essential' ? colors.green : look.color) : colors.line },
                      !available && { opacity: 0.4 },
                    ]}
                  >
                    <Text numberOfLines={1} style={[styles.packageName, { color: active ? look.ink : colors.ink }]}>{look.label}</Text>
                    <Text numberOfLines={1} style={[styles.packagePrice, { color: active ? look.ink : colors.muted }]}>
                      {id === 'essential' ? 'Included' : extra === null ? 'At checkout' : `+${formatPrice(extra)}`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable onPress={() => setShowDetails((value) => !value)} style={styles.detailsToggle} accessibilityRole="button" accessibilityState={{ expanded: showDetails }}>
              <Text style={styles.detailsToggleText}>{PACKAGES[level].tagline}</Text>
              <Icon name={showDetails ? 'chevron-up' : 'chevron-down'} size={16} color={colors.green} />
            </Pressable>
            {showDetails && (
              <MotiView from={{ opacity: 0, translateY: -4 }} animate={{ opacity: 1, translateY: 0 }} transition={{ type: 'timing', duration: 180 }}>
                {packageFeatures(level).map((feature) => {
                  const added = feature.level === level && level !== 'essential';
                  return (
                    <View key={feature.key} style={styles.feature}>
                      <Icon name="checkmark-circle" size={16} color={added ? colors.yellowDeep : colors.green} />
                      <Text style={[styles.featureText, added && styles.featureNew]}>{feature.label}</Text>
                    </View>
                  );
                })}
                {PACKAGE_LEVEL[level] < 2 ? <Text style={styles.featureHint}>Choose a higher level for more care in packing.</Text> : null}
              </MotiView>
            )}
          </View>
        )}
        </ScrollView>

        <View style={styles.actions}>
          <View style={[styles.stepper, { backgroundColor: tierTheme.soft }]}>
            <Pressable onPress={() => {
              const next = Math.max(minQty, qty - 1);
              updateQuantity(next);
              setQtyText(String(next));
            }} style={styles.stepBtn} accessibilityLabel="Less">
              <Icon name="remove" size={26} color={tierTheme.icon} />
            </Pressable>
            <TextInput
              value={qtyText}
              onChangeText={(value) => {
                setQtyText(value);
                if (/^\d*\.?\d*$/.test(value) && value !== '') {
                  const parsed = Number(value);
                  if (parsed > 0 && parsed <= 10000) updateQuantity(parsed);
                }
              }}
              keyboardType="decimal-pad"
              onEndEditing={({ nativeEvent }) => {
                const parsed = Number(nativeEvent.text);
                const next = !Number.isFinite(parsed) || parsed < minQty || parsed > 10000 ? minQty : parsed;
                updateQuantity(next);
                setQtyText(String(next));
              }}
              style={styles.qty}
              accessibilityLabel="Enter product quantity"
            />
            <Pressable onPress={() => {
              const next = Math.min(10000, qty + 1);
              updateQuantity(next);
              setQtyText(String(next));
            }} style={styles.stepBtn} accessibilityLabel="More" disabled={qty >= 10000}>
              <Icon name="add" size={26} color={tierTheme.icon} />
            </Pressable>
          </View>

          <View ref={btn} collapsable={false} style={styles.addButtonWrap}>
            <MotiView
              animate={{ scale: pressed ? 0.9 : 1 }}
              transition={{ type: 'spring', damping: 10, stiffness: 300 }}
            >
              <Pressable
                onPress={onAdd}
                style={[styles.addBtn, { backgroundColor: tierTheme.button }]}
                accessibilityRole="button"
                accessibilityLabel={`Add ${qty} ${product.unit}${level === 'essential' ? '' : `, ${PACKAGES[level].label} packaging,`} to basket${unitPrice === null ? '' : ` for ${formatPrice(unitPrice * qty)}`}`}
              >
                <Icon name="cart" size={20} color={tierTheme.buttonText} />
                <Text numberOfLines={1} style={[styles.addText, { color: tierTheme.buttonText }]}>Add to basket</Text>
              </Pressable>
            </MotiView>
            <CelebrationModal
              visible={unlocked !== null}
              volumeTier={unlocked?.tier}
              title={`Congratulations! ${unlocked?.tier === 'mega_bulk' ? 'Mega-bulk' : 'Bulk'} unlocked`}
              message={`${product.name} now qualifies for ${unlocked?.tier === 'mega_bulk' ? 'mega-bulk' : 'bulk'} pricing${unlocked?.inBasket ? ' in your basket' : ''}.`}
              detail={unlocked?.inBasket ? 'Your combined basket quantity qualifies for this price.' : 'The price shown is per unit for this product and quantity.'}
              buttonLabel="Continue shopping"
              onClose={() => setUnlocked(null)}
            />
          </View>
        </View>
      </MotiView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  hero: { height: '54%', backgroundColor: colors.line },
  back: { position: 'absolute', left: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '48%', backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 20, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 16, elevation: 12 },
  badge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#E8F5E9', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20 },
  badgeText: { flexShrink: 1, color: colors.green, fontWeight: '800', fontSize: 13 },
  name: { fontSize: 26, fontWeight: '900', color: colors.ink, marginTop: 10 },
  optionRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  dot: { width: 14, height: 14, borderRadius: 7, marginRight: 4, borderWidth: 1, borderColor: 'rgba(0,0,0,0.15)' },
  optionLabel: { fontSize: 16, fontWeight: '700', color: colors.muted, marginLeft: 2, flexShrink: 1 },
  price: { fontSize: 21, fontWeight: '800', color: colors.green, marginTop: 4 },
  unit: { fontSize: 14, color: colors.muted, fontWeight: '500' },
  sheetTall: { height: '64%' },
  heroShort: { height: '38%' },
  body: { flex: 1, minHeight: 0 },
  credit: { color: colors.muted, fontSize: 11, marginTop: 4, textDecorationLine: 'underline' },
  bodyContent: { paddingBottom: 12 },
  heroBadge: { position: 'absolute', left: 70, right: 16, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.94)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16 },
  heroBadgeText: { flexShrink: 1, fontWeight: '800', fontSize: 13, color: colors.ink },
  thumbs: { position: 'absolute', left: 0, right: 0, bottom: H * 0.02 + 10 },
  thumbsRow: { gap: 8, paddingHorizontal: 16 },
  thumb: { width: 52, height: 52, borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', backgroundColor: colors.white },
  thumbActive: { borderColor: colors.green, borderWidth: 3 },
  group: { marginTop: 12 },
  groupTitle: { fontSize: 12, fontWeight: '900', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  chipRow: { flexDirection: 'row', alignItems: 'center' },
  packages: { flexDirection: 'row', gap: 8, marginTop: 8 },
  package: { flex: 1, minHeight: 58, borderRadius: radius.lg, borderWidth: 2, paddingHorizontal: 8, paddingVertical: 8, justifyContent: 'center' },
  packageName: { fontWeight: '900', fontSize: 14 },
  packagePrice: { fontWeight: '700', fontSize: 12, marginTop: 2 },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8, alignSelf: 'flex-start', minHeight: 32 },
  detailsToggleText: { color: colors.green, fontWeight: '800', fontSize: 13 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 3 },
  featureText: { color: colors.ink, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  featureNew: { fontWeight: '900' },
  featureHint: { color: colors.muted, fontSize: 12, marginTop: 4 },
  facts: { color: colors.green, fontWeight: '800', fontSize: 13, marginTop: 6 },
  chips: { gap: 8, paddingTop: 10, paddingRight: 8 },
  chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 19, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white, maxWidth: 220 },
  chipText: { fontWeight: '800', fontSize: 13, color: colors.ink },
  orderTotal: { color: colors.muted, fontWeight: '700', fontSize: 14, marginTop: 3 },
  actions: { flexDirection: 'row', gap: 10, paddingTop: 10, marginBottom: 4, alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F1F8E9', borderRadius: radius.lg, padding: 4 },
  stepBtn: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  qty: { width: 56, textAlign: 'center', fontSize: 17, fontWeight: '900', color: colors.ink, paddingVertical: 8 },
  addButtonWrap: { flex: 1, minWidth: 0 },
  addBtn: { minHeight: 54, borderRadius: radius.lg, backgroundColor: colors.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  disabled: { backgroundColor: colors.muted },
  addText: { flexShrink: 1, color: colors.white, fontSize: 14, fontWeight: '900' },
});
