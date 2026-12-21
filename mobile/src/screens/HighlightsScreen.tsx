import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import LogoLoader from '../components/LogoLoader';
import { withSavedCopy } from '../lib/offline';
import { ActivityIndicator, AppState, Dimensions, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../components/Icon';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useReducedMotion } from 'react-native-reanimated';
import ProductCard from '../components/ProductCard';
import ProductImage from '../components/ProductImage';
import PromoStage, { type StageSlide } from '../components/PromoStage';
import MealPlanner from '../components/MealPlanner';
import { API_URL } from '../lib/supabase';
import { getCustomerApiToken } from '../lib/customer-auth';
import { useCurrency } from '../lib/currency';
import { labeledName, smallestWorthwhile } from '../lib/variants';
import { useStore } from '../store/StoreContext';
import { colors, radius } from '../theme';
import type { Product } from '../types';

type SectionId = 'recommended' | 'special' | 'trending' | 'picked' | 'budget';
type Section = { id: SectionId; title: string; subtitle: string; items: Product[] };
type Combo = { id: string; name: string; description: string | null; total: number; lines: { qty: number; total: number; product: Product }[] };
type Data = { sections: Section[]; combos: Combo[] };

const W = Dimensions.get('window').width;
const HERO_W = W - 32;
const CARD_W = 172;
const BUDGET_KEY = 'saplaya.highlights.budget';
const ICONS: Record<SectionId | 'combos', IconName> = {
  recommended: 'star', special: 'gift', combos: 'layers', trending: 'flame', picked: 'heart', budget: 'wallet',
};
/** Platform colours only: green, yellow and white. */
const HERO_LOOK: Record<SectionId | 'combos', { bg: [string, string]; ink: string; chip: string; chipInk: string }> = {
  recommended: { bg: ['#2E7D32', '#1B5E20'], ink: colors.white, chip: colors.yellow, chipInk: colors.ink },
  special: { bg: ['#FFD54F', '#FFB300'], ink: colors.ink, chip: colors.green, chipInk: colors.white },
  combos: { bg: ['#1B5E20', '#2E7D32'], ink: colors.white, chip: colors.yellow, chipInk: colors.ink },
  trending: { bg: ['#FFFFFF', '#E8F5E9'], ink: colors.ink, chip: colors.green, chipInk: colors.white },
  picked: { bg: ['#E8F5E9', '#FFFFFF'], ink: colors.ink, chip: colors.green, chipInk: colors.white },
  budget: { bg: ['#FFF8E1', '#FFD54F'], ink: colors.ink, chip: colors.green, chipInk: colors.white },
};

const isProduct = (value: any): value is Product => value && typeof value.id === 'string' && typeof value.name === 'string' && typeof value.retail_price === 'number' && typeof value.unit === 'string';

function parse(raw: any): Data | null {
  if (!raw || !Array.isArray(raw.sections)) return null;
  const sections = raw.sections.filter((section: any) => typeof section?.id === 'string' && Array.isArray(section.items))
    .map((section: any) => ({ id: section.id, title: String(section.title), subtitle: String(section.subtitle ?? ''), items: section.items.filter(isProduct) }));
  const combos = (Array.isArray(raw.combos) ? raw.combos : []).map((combo: any) => ({
    id: String(combo.id), name: String(combo.name), description: combo.description ?? null, total: Number(combo.total),
    lines: (Array.isArray(combo.lines) ? combo.lines : []).filter((line: any) => isProduct(line?.product) && line.qty > 0),
  })).filter((combo: Combo) => combo.lines.length >= 2);
  return { sections, combos };
}

/** A row that moves on by itself, one card at a time, and pauses while touched. */
function AutoRow<T>({ data, keyOf, render, width, interval }: { data: T[]; keyOf: (item: T) => string; render: (item: T, index: number) => React.ReactElement; width: number; interval: number }) {
  const list = useRef<FlatList<T>>(null);
  const index = useRef(0);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (paused || reduced || data.length < 2) return undefined;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      index.current = (index.current + 1) % data.length;
      list.current?.scrollToOffset({ offset: index.current * (width + 12), animated: true });
    }, interval);
    return () => clearInterval(timer);
  }, [data.length, interval, paused, reduced, width]);
  useEffect(() => () => { if (resume.current) clearTimeout(resume.current); }, []);
  const hold = () => {
    setPaused(true);
    if (resume.current) clearTimeout(resume.current);
    resume.current = setTimeout(() => setPaused(false), interval * 2);
  };
  return (
    <FlatList
      ref={list}
      data={data}
      horizontal
      keyExtractor={keyOf}
      showsHorizontalScrollIndicator={false}
      snapToInterval={width + 12}
      decelerationRate="fast"
      contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
      onScrollBeginDrag={hold}
      onMomentumScrollEnd={(event) => { index.current = Math.round(event.nativeEvent.contentOffset.x / (width + 12)); }}
      renderItem={({ item, index: position }) => <View style={{ width }}>{render(item, position)}</View>}
    />
  );
}

function Heading({ id, title, subtitle }: { id: SectionId | 'combos'; title: string; subtitle: string }) {
  const warm = id === 'special' || id === 'budget';
  return (
    <View style={styles.heading}>
      <View style={[styles.headingIcon, { backgroundColor: warm ? colors.yellow : colors.green }]}>
        <Icon name={ICONS[id]} size={18} color={warm ? colors.ink : colors.white} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.headingTitle}>{title}</Text>
        {!!subtitle && <Text style={styles.headingSub}>{subtitle}</Text>}
      </View>
    </View>
  );
}

/** Saplaya Highlights: recommended, specials, combos, trending, picked for you and budget basics. */
export default function HighlightsScreen({ navigation }: any) {
  const store = useStore();
  const { formatPrice } = useCurrency();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [budgetText, setBudgetText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const token = await getCustomerApiToken().catch(() => null);
      const body = await withSavedCopy('highlights', async () => {
        let response: Response;
        try {
          response = await fetch(`${API_URL}/highlights`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        } catch {
          throw new Error('Network request failed.');
        }
        if (!response.ok) throw new Error(`The request failed (${response.status}).`);
        return response.json();
      });
      const parsed = parse(body);
      if (parsed) { setData(parsed); setFailed(false); } else setFailed(true);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { void load(); AsyncStorage.getItem(BUDGET_KEY).then((value) => setBudgetText(value ?? '')).catch(() => {}); }, [load]);

  const open = (product: Product) => navigation.navigate('Product', { product });
  const section = (id: SectionId) => data?.sections.find((item) => item.id === id && item.items.length);
  // The same deck as the website: the brand promise first, then live slides from today's highlights.
  const hero = useMemo<StageSlide[]>(() => {
    const poster = 'https://www.saplaya.org/hero/market-poster.jpg';
    const posterCredit = 'Photo: Inyor4mr, CC BY-SA 4.0';
    const shelf = (items: Product[]) => items.filter((item) => item.image_url).slice(0, 3);
    const scene = (items: Product[]) => items.find((item) => item.image_url && item.image_fit === 'fill')?.image_url ?? null;
    const names = (items: { name: string }[]) => {
      const list = [...new Set(items.map((item) => item.name))].slice(0, 3);
      return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '';
    };
    const backdrop = (items: Product[]) => { const photo = scene(items); return photo ? { image: photo } : { image: poster, credit: posterCredit }; };
    const slides: StageSlide[] = [{
      id: 'promise', eyebrow: 'You order, We deliver', headline: 'Straight from the market to your door', highlight: ['market', 'door'],
      body: 'Vegetables, fruit, grains and flour, bought fresh and brought to you. Order a little for your kitchen or a lot for your shop.',
      image: poster, credit: posterCredit, showcase: [], durationMs: 8000,
      ctas: [{ label: 'Order now', target: 'market', primary: true }, { label: 'Fresh harvest', target: 'recommended' }],
    }];
    if (!data) return slides;
    const find = (id: SectionId) => data.sections.find((item) => item.id === id && item.items.length);
    const recommended = find('recommended');
    if (recommended) slides.push({
      id: 'harvest', eyebrow: 'Today’s fresh harvest', headline: recommended.subtitle || 'Picked for you today', highlight: ['today', 'fresh', 'fair'],
      body: `${names(shelf(recommended.items).length ? shelf(recommended.items) : recommended.items)}${recommended.items.length > 3 ? ' and more' : ''}, all in stock now.`,
      ...backdrop(recommended.items), showcase: shelf(recommended.items),
      ctas: [{ label: 'See the harvest', target: 'recommended', primary: true }, { label: 'Order now', target: 'market' }],
    });
    const special = find('special');
    if (special) slides.push({
      id: 'specials', eyebrow: special.title, headline: special.subtitle || 'Picked out for you', highlight: ['different', 'you'],
      body: `Picked out for you: ${names(shelf(special.items).length ? shelf(special.items) : special.items)}.`,
      ...backdrop(special.items), showcase: shelf(special.items),
      ctas: [{ label: 'See them all', target: 'special', primary: true }, { label: 'Order now', target: 'market' }],
    });
    if (data.combos.length) {
      const products = data.combos.flatMap((combo) => combo.lines.map((line) => line.product));
      slides.push({
        id: 'combos', eyebrow: 'Ready baskets', headline: 'A whole meal, packed in one tap', highlight: ['meal', 'one'],
        body: `${names(data.combos)}. Everything for the pot, already put together.`,
        ...backdrop(products), showcase: shelf(products),
        ctas: [{ label: 'See the baskets', target: 'combos', primary: true }],
      });
    }
    const budget = find('budget');
    if (budget) slides.push({
      id: 'budget', eyebrow: budget.title, headline: budget.subtitle || 'Tell us your budget, we’ll fill the basket', highlight: ['budget'],
      body: 'Set an amount and see how far it goes on everyday basics.',
      ...backdrop(budget.items), showcase: shelf(budget.items),
      ctas: [{ label: 'Plan my basket', target: 'budget', primary: true }],
    });
    return slides;
  }, [data]);
  const scrollRef = useRef<ScrollView>(null);
  const sectionY = useRef<Record<string, number>>({});
  const mark = (id: string) => (event: { nativeEvent: { layout: { y: number } } }) => { sectionY.current[id] = event.nativeEvent.layout.y; };
  const stageAction = (target: string) => {
    if (target === 'market') { navigation.navigate('Home'); return; }
    const y = sectionY.current[target];
    if (typeof y === 'number') scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
  };

  const budget = Number(budgetText.replace(/[^\d]/g, '')) || 0;
  const total = Math.round(store.lines.reduce((sum, line) => sum + (store.linePrice(line) ?? 0) * line.qty, 0));
  const left = budget - total;
  const setBudget = (value: string) => {
    const digits = value.replace(/[^\d]/g, '').slice(0, 10);
    setBudgetText(digits ? Number(digits).toLocaleString('en-US') : '');
    setNote(null);
    void (digits ? AsyncStorage.setItem(BUDGET_KEY, digits) : AsyncStorage.removeItem(BUDGET_KEY)).catch(() => {});
  };
  const fill = () => {
    const basics = section('budget')?.items ?? [];
    const inBasket = new Set(store.lines.map((line) => line.product.id));
    let remaining = left;
    const picks: { product: Product; qty: number }[] = [];
    for (const product of basics) {
      if (inBasket.has(product.id) || product.stock <= 0 || !(product.retail_price > 0)) continue;
      const qty = Math.max(smallestWorthwhile(product), product.variant?.min_order_qty ?? 0);
      const cost = Math.round(qty * product.retail_price);
      if (qty > product.stock || cost > remaining) continue;
      picks.push({ product, qty });
      remaining -= cost;
    }
    // A bigger budget: keep topping up each item in turn until the money is used.
    for (let round = 0; round < 400 && picks.length; round += 1) {
      let more = false;
      for (const pick of picks) {
        const step = /^(kg|kilogram|kilo|l|litre|liter|ltr)$/i.test(pick.product.unit.trim()) ? 0.25 : 1;
        const cost = Math.round(step * pick.product.retail_price);
        if (cost > remaining || pick.qty + step > pick.product.stock) continue;
        pick.qty = Math.round((pick.qty + step) * 100) / 100;
        remaining -= cost;
        more = true;
      }
      if (!more) break;
    }
    picks.forEach((pick) => store.add(pick.product, pick.qty));
    setNote(picks.length ? `Added ${picks.length} ${picks.length === 1 ? 'item' : 'items'} and topped up the amounts.` : 'Nothing more fits this budget.');
  };
  const addCombo = (combo: Combo) => {
    combo.lines.forEach((line) => store.add(line.product, line.qty));
    setAdded(combo.id);
    setTimeout(() => setAdded((current) => (current === combo.id ? null : current)), 2400);
  };

  if (!data) {
    return (
      <SafeAreaView style={styles.root} edges={['top']}>
        <View style={styles.center}>
          {failed ? (
            <>
              <Text style={styles.headingTitle}>Highlights could not load.</Text>
              <Pressable onPress={() => { setFailed(false); void load(); }} style={styles.primary} accessibilityRole="button"><Text style={styles.primaryText}>Try again</Text></Pressable>
            </>
          ) : <LogoLoader />}
        </View>
      </SafeAreaView>
    );
  }

  const productRow = (id: SectionId, interval: number) => {
    const value = section(id);
    if (!value) return null;
    return (
      <View style={styles.block} key={id} onLayout={mark(id)}>
        <Heading id={id} title={value.title} subtitle={value.subtitle} />
        <AutoRow data={value.items} keyOf={(item) => item.id} width={CARD_W} interval={interval}
          render={(product, index) => <ProductCard product={product} index={index} onPress={() => open(product)} />} />
      </View>
    );
  };
  const basics = section('budget');

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: 140 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={colors.green} />}>
        <Text style={styles.pageTitle}>Highlights</Text>
        {hero.length > 0 && (
          <PromoStage slides={hero} width={HERO_W} onAction={stageAction} onOpen={open} formatPrice={formatPrice} />
        )}
        {productRow('recommended', 4200)}
        {productRow('special', 4800)}
        {data.combos.length > 0 && (
          <View style={styles.block} onLayout={mark('combos')}>
            <Heading id="combos" title="Combos" subtitle="Ready baskets for a meal or a week" />
            <AutoRow data={data.combos} keyOf={(combo) => combo.id} width={260} interval={5200} render={(combo) => (
              <View style={styles.combo}>
                <View style={styles.comboPhotos}>
                  {combo.lines.slice(0, 4).map((line) => (
                    <View key={line.product.id} style={styles.comboPhoto}><ProductImage uri={line.product.image_url} name={line.product.name} style={StyleSheet.absoluteFill} /></View>
                  ))}
                </View>
                <Text style={styles.comboName}>{combo.name}</Text>
                {!!combo.description && <Text style={styles.headingSub}>{combo.description}</Text>}
                {combo.lines.map((line) => (
                  <View key={line.product.id} style={styles.comboLine}>
                    <Text style={styles.comboLineText} numberOfLines={1}>{labeledName(line.product)} · {line.qty} {line.product.unit}</Text>
                    <Text style={styles.comboLineText}>{formatPrice(line.total)}</Text>
                  </View>
                ))}
                <View style={styles.comboFoot}>
                  <Text style={styles.comboTotal}>{formatPrice(combo.total)}</Text>
                  <Pressable onPress={() => addCombo(combo)} accessibilityRole="button" accessibilityLabel={`Add all of ${combo.name}`} style={[styles.primary, added === combo.id && { backgroundColor: '#E8F5E9' }]}>
                    <Icon name={added === combo.id ? 'checkmark' : 'basket'} size={16} color={added === combo.id ? colors.green : colors.white} />
                    <Text style={[styles.primaryText, added === combo.id && { color: colors.green }]}>{added === combo.id ? 'Added' : 'Add all'}</Text>
                  </Pressable>
                </View>
              </View>
            )} />
          </View>
        )}
        {productRow('trending', 4600)}
        {productRow('picked', 5100)}
        {basics && (
          <View style={styles.block} onLayout={mark('budget')}>
            <Heading id="budget" title={basics.title} subtitle={basics.subtitle} />
            <View style={styles.planner}>
              <Text style={styles.plannerLabel}>Your budget</Text>
              <View style={styles.budgetInput}>
                <Text style={styles.headingSub}>TSh</Text>
                <TextInput value={budgetText} onChangeText={setBudget} keyboardType="number-pad" placeholder="Any amount" placeholderTextColor={colors.muted} style={styles.budgetText} accessibilityLabel="Your budget in Tanzanian shillings" />
              </View>
              <View style={styles.comboLine}>
                <Text style={styles.headingSub}>Basket {formatPrice(total)}</Text>
                {budget > 0 && <Text style={[styles.plannerLeft, left < 0 && { color: '#B71C1C' }]}>{left < 0 ? `${formatPrice(-left)} over` : `${formatPrice(left)} left`}</Text>}
              </View>
              <View style={styles.bar}><View style={[styles.barFill, { width: `${budget > 0 ? Math.min(100, Math.round((total / budget) * 100)) : 0}%`, backgroundColor: left < 0 ? '#B71C1C' : total >= budget * 0.9 ? colors.yellowDeep : colors.green }]} /></View>
              <View style={styles.quick}>
                {[2000, 5000, 10000, 20000, 50000, 100000].map((amount) => (
                  <Pressable key={amount} onPress={() => setBudget(String(amount))} accessibilityRole="button" style={[styles.quickChip, budget === amount && { borderColor: colors.green, backgroundColor: '#E8F5E9' }]}>
                    <Text style={styles.quickText}>{formatPrice(amount)}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable onPress={fill} disabled={left <= 0} accessibilityRole="button" style={[styles.primary, { alignSelf: 'flex-start' }, left <= 0 && { opacity: 0.5 }]}>
                <Icon name="wallet" size={16} color={colors.white} />
                <Text style={styles.primaryText}>Fill my budget</Text>
              </Pressable>
              <Text style={styles.headingSub}>{note ?? (budget > 0 && budget < 500 ? 'Most items start at TSh 500. Saplaya will suggest what fits.' : 'Any amount works. Delivery is added at checkout.')}</Text>
            </View>
            <MealPlanner budget={budget} formatPrice={formatPrice} />
            <AutoRow data={basics.items} keyOf={(item) => item.id} width={CARD_W} interval={5000}
              render={(product, index) => <ProductCard product={product} index={index} onPress={() => open(product)} />} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  pageTitle: { fontSize: 28, fontWeight: '900', color: colors.ink, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  block: { marginTop: 26 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, marginBottom: 10 },
  headingIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  headingTitle: { fontSize: 20, fontWeight: '900', color: colors.ink },
  headingSub: { fontSize: 13, color: colors.muted, fontWeight: '600' },
  combo: { gap: 6, padding: 14, borderRadius: radius.lg, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, minHeight: 300 },
  comboPhotos: { flexDirection: 'row', justifyContent: 'center', paddingVertical: 8, backgroundColor: '#E8F5E9', borderRadius: 18, marginBottom: 4 },
  comboPhoto: { width: 54, height: 54, marginLeft: -8, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.white, borderWidth: 2, borderColor: colors.white },
  comboName: { fontSize: 17, fontWeight: '900', color: colors.ink },
  comboLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  comboLineText: { flexShrink: 1, fontSize: 13, color: colors.ink, fontWeight: '600' },
  comboFoot: { marginTop: 'auto', paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  comboTotal: { fontSize: 18, fontWeight: '900', color: '#1B5E20' },
  primary: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.green },
  primaryText: { color: colors.white, fontWeight: '900' },
  planner: { marginHorizontal: 16, marginBottom: 12, gap: 8, padding: 14, borderRadius: radius.lg, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  plannerLabel: { fontWeight: '900', color: colors.ink },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quickChip: { minHeight: 34, paddingHorizontal: 11, justifyContent: 'center', borderRadius: 17, borderWidth: 1, borderColor: colors.line },
  quickText: { fontSize: 12, fontWeight: '800', color: colors.ink },
  budgetInput: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 16, borderWidth: 2, borderColor: colors.line },
  budgetText: { flex: 1, minHeight: 48, fontSize: 18, fontWeight: '900', color: colors.ink },
  plannerLeft: { fontWeight: '900', color: '#1B5E20' },
  bar: { height: 10, borderRadius: 5, backgroundColor: colors.line, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 5 },
});
