import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ProductImage from './ProductImage';
import { API_URL } from '../lib/supabase';
import { labeledName } from '../lib/variants';
import { useStore } from '../store/StoreContext';
import { colors, radius } from '../theme';
import type { Product } from '../types';

const KITCHEN_KEY = 'saplaya.highlights.kitchen';
const UTENSILS = ['Gas stove', 'Electric stove', 'Charcoal stove (jiko)', 'Oven', 'Microwave', 'Pot (sufuria)', 'Frying pan', 'Pressure cooker', 'Rice cooker', 'Blender', 'Fridge', 'Grill', 'Steamer', 'Kettle'];
const DISHES = ['Ugali', 'Rice (wali)', 'Pilau', 'Chapati', 'Beans (maharage)', 'Greens (mboga za majani)', 'Stews', 'Soups', 'Salads', 'Juices and smoothies', 'Porridge (uji)', 'No meat'];
const DAYS = [1, 3, 7];

type Kitchen = { utensils: string[]; likes: string; avoid: string; people: number; days: number };
type Meal = { name: string; description: string; uses: string[]; utensils: string[] };
type Plan = { meals: Meal[]; note: string | null; total: number; budget: number; lines: { qty: number; total: number; product: Product }[] };
const EMPTY: Kitchen = { utensils: [], likes: '', avoid: '', people: 1, days: 1 };

function parsePlan(body: any): Plan | null {
  if (!body || !Array.isArray(body.meals) || !Array.isArray(body.lines)) return null;
  return {
    meals: body.meals.filter((meal: any) => typeof meal?.name === 'string').map((meal: any) => ({
      name: meal.name,
      description: String(meal.description ?? ''),
      uses: Array.isArray(meal.uses) ? meal.uses.map(String) : [],
      utensils: Array.isArray(meal.utensils) ? meal.utensils.map(String) : [],
    })),
    note: typeof body.note === 'string' ? body.note : null,
    total: Number(body.total) || 0,
    budget: Number(body.budget) || 0,
    lines: body.lines.filter((line: any) => typeof line?.product?.id === 'string' && Number(line.qty) > 0)
      .map((line: any) => ({ qty: Number(line.qty), total: Number(line.total) || 0, product: line.product as Product })),
  };
}

function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, on && styles.chipOn]}>
      {on && <Ionicons name="checkmark" size={13} color={colors.white} />}
      <Text style={[styles.chipText, on && { color: colors.white }]}>{label}</Text>
    </Pressable>
  );
}

const amountLabel = (qty: number, unit: string) => `${Number.isInteger(qty) ? qty : qty.toFixed(2).replace(/0$/, '')} ${unit}`;

/** Meal ideas and a shopping list from Saplaya Intelligence, based on the budget, kitchen and tastes. */
export default function MealPlanner({ budget, formatPrice }: { budget: number; formatPrice: (tzs: number) => string }) {
  const store = useStore();
  const [kitchen, setKitchen] = useState<Kitchen>(EMPTY);
  const [custom, setCustom] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KITCHEN_KEY).then((raw) => {
      const saved = raw ? JSON.parse(raw) : null;
      if (saved && Array.isArray(saved.utensils)) setKitchen({ ...EMPTY, ...saved });
    }).catch(() => {});
  }, []);
  const update = (change: Partial<Kitchen>) => setKitchen((current) => {
    const next = { ...current, ...change };
    void AsyncStorage.setItem(KITCHEN_KEY, JSON.stringify(next)).catch(() => {});
    return next;
  });
  const toggleTool = (tool: string) => update({ utensils: kitchen.utensils.includes(tool) ? kitchen.utensils.filter((item) => item !== tool) : [...kitchen.utensils, tool].slice(0, 24) });
  const addTool = () => {
    const tool = custom.trim().slice(0, 40);
    if (tool && !kitchen.utensils.includes(tool)) update({ utensils: [...kitchen.utensils, tool].slice(0, 24) });
    setCustom('');
  };
  const liked = kitchen.likes.split(',').map((part) => part.trim()).filter(Boolean);
  const toggleDish = (dish: string) => update({ likes: (liked.includes(dish) ? liked.filter((part) => part !== dish) : [...liked, dish]).join(', ').slice(0, 400) });

  const suggest = async () => {
    if (!(budget > 0)) { setError('Enter your budget above first. Any amount works.'); return; }
    setLoading(true);
    setError('');
    setAdded(false);
    try {
      const response = await fetch(`${API_URL}/highlights/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ budget, utensils: kitchen.utensils, likes: kitchen.likes, avoid: kitchen.avoid, people: kitchen.people, days: kitchen.days }),
      });
      const body = await response.json().catch(() => null);
      const parsed = response.ok ? parsePlan(body) : null;
      if (!parsed) throw new Error(body?.error ?? 'Saplaya could not make a plan this time. Please try again.');
      setPlan(parsed);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Saplaya could not make a plan this time. Please try again.');
    } finally {
      setLoading(false);
    }
  };
  const addAll = () => {
    plan?.lines.forEach((line) => store.add(line.product, line.qty));
    setAdded(true);
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.badge}><Ionicons name="restaurant" size={18} color={colors.white} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Plan meals with Saplaya</Text>
          <Text style={styles.sub}>Tell us what is in your kitchen and what you like. Saplaya suggests meals and a shopping list that fits your budget.</Text>
        </View>
      </View>

      <Text style={styles.label}>What do you have in your kitchen?</Text>
      <View style={styles.wrap}>
        {UTENSILS.map((tool) => <Chip key={tool} on={kitchen.utensils.includes(tool)} label={tool} onPress={() => toggleTool(tool)} />)}
        {kitchen.utensils.filter((tool) => !UTENSILS.includes(tool)).map((tool) => <Chip key={tool} on label={tool} onPress={() => toggleTool(tool)} />)}
      </View>
      <View style={styles.row}>
        <TextInput value={custom} onChangeText={setCustom} onSubmitEditing={addTool} maxLength={40} placeholder="Something else, e.g. clay pot" placeholderTextColor={colors.muted} style={[styles.input, { flex: 1 }]} accessibilityLabel="Add another kitchen tool" />
        <Pressable onPress={addTool} accessibilityRole="button" style={styles.ghost}><Ionicons name="add" size={16} color={colors.ink} /><Text style={styles.ghostText}>Add</Text></Pressable>
      </View>

      <Text style={styles.label}>What do you like to cook or eat?</Text>
      <View style={styles.wrap}>
        {DISHES.map((dish) => <Chip key={dish} on={liked.includes(dish)} label={dish} onPress={() => toggleDish(dish)} />)}
      </View>
      <TextInput value={kitchen.likes} onChangeText={(text) => update({ likes: text.slice(0, 400) })} multiline placeholder="Your menu or favourite meals" placeholderTextColor={colors.muted} style={[styles.input, { minHeight: 60, textAlignVertical: 'top' }]} accessibilityLabel="Meals you like" />
      <Text style={styles.label}>Anything to avoid?</Text>
      <TextInput value={kitchen.avoid} onChangeText={(text) => update({ avoid: text.slice(0, 200) })} placeholder="Allergies, dislikes or diet (optional)" placeholderTextColor={colors.muted} style={styles.input} />

      <View style={[styles.row, { flexWrap: 'wrap', gap: 14 }]}>
        <View style={styles.stepper}>
          <Pressable onPress={() => update({ people: Math.max(1, kitchen.people - 1) })} accessibilityLabel="Fewer people" style={styles.stepButton}><Ionicons name="remove" size={16} color={colors.ink} /></Pressable>
          <Text style={styles.stepValue}>{kitchen.people} {kitchen.people === 1 ? 'person' : 'people'}</Text>
          <Pressable onPress={() => update({ people: Math.min(50, kitchen.people + 1) })} accessibilityLabel="More people" style={styles.stepButton}><Ionicons name="add" size={16} color={colors.ink} /></Pressable>
        </View>
        <View style={styles.segment}>
          {DAYS.map((days) => (
            <Pressable key={days} onPress={() => update({ days })} accessibilityRole="radio" accessibilityState={{ checked: kitchen.days === days }} style={[styles.segmentItem, kitchen.days === days && { backgroundColor: colors.green }]}>
              <Text style={[styles.chipText, kitchen.days === days && { color: colors.white }]}>{days === 1 ? '1 day' : days === 7 ? '1 week' : `${days} days`}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Pressable onPress={() => void suggest()} disabled={loading} accessibilityRole="button" style={[styles.primary, loading && { opacity: 0.6 }]}>
        {loading ? <ActivityIndicator color={colors.yellow} /> : <Ionicons name="restaurant" size={16} color={colors.yellow} />}
        <Text style={styles.primaryText}>{loading ? 'Planning your meals…' : 'Suggest meals'}</Text>
      </Pressable>
      {!!error && <Text style={styles.error}>{error}</Text>}

      {plan && !loading && (
        <View style={styles.result}>
          {plan.note && <Text style={styles.note}>{plan.note}</Text>}
          {plan.meals.length > 0 && <Text style={styles.title}>Meals you can make</Text>}
          {plan.meals.map((meal) => (
            <View key={meal.name} style={styles.meal}>
              <Text style={styles.mealName}>{meal.name}</Text>
              {!!meal.description && <Text style={styles.sub}>{meal.description}</Text>}
              {meal.uses.length > 0 && <Text style={styles.small}>Uses: {meal.uses.join(', ')}</Text>}
              {meal.utensils.length > 0 && <Text style={styles.small}>Cook with: {meal.utensils.join(', ')}</Text>}
            </View>
          ))}
          {plan.lines.length > 0 && (
            <>
              <View style={[styles.row, { justifyContent: 'space-between' }]}>
                <Text style={styles.title}>Shopping list</Text>
                <Text style={styles.sub}>{formatPrice(plan.total)} of {formatPrice(plan.budget)}</Text>
              </View>
              {plan.lines.map((line) => (
                <View key={line.product.id} style={styles.line}>
                  <View style={styles.thumb}><ProductImage uri={line.product.image_url} name={line.product.name} style={StyleSheet.absoluteFill} /></View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={styles.mealName}>{labeledName(line.product)}</Text>
                    <Text style={styles.small}>{amountLabel(line.qty, line.product.unit)}</Text>
                  </View>
                  <Text style={styles.mealName}>{formatPrice(line.total)}</Text>
                </View>
              ))}
              <Pressable onPress={addAll} accessibilityRole="button" style={[styles.primary, { backgroundColor: colors.green }]}>
                <Ionicons name={added ? 'checkmark' : 'basket'} size={16} color={colors.white} />
                <Text style={[styles.primaryText, { color: colors.white }]}>{added ? 'Added to your basket' : 'Add all to basket'}</Text>
              </Pressable>
              <Text style={styles.small}>Prices are today’s. Delivery is added at checkout.</Text>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 12, gap: 10, padding: 14, borderRadius: radius.lg, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.green },
  title: { fontSize: 16, fontWeight: '900', color: colors.ink },
  sub: { fontSize: 13, color: colors.muted, fontWeight: '600' },
  small: { fontSize: 12, color: colors.muted },
  label: { marginTop: 4, fontWeight: '900', color: colors.ink },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 34, paddingHorizontal: 11, borderRadius: 17, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  chipOn: { borderColor: colors.green, backgroundColor: colors.green },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  input: { minHeight: 42, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.line, color: colors.ink, fontSize: 15 },
  ghost: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 42, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.line },
  ghostText: { fontWeight: '800', color: colors.ink },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 22, borderWidth: 1, borderColor: colors.line },
  stepButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 72, textAlign: 'center', fontWeight: '900', color: colors.ink },
  segment: { flexDirection: 'row', padding: 2, borderRadius: 22, borderWidth: 1, borderColor: colors.line },
  segmentItem: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, justifyContent: 'center' },
  primary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, paddingHorizontal: 18, borderRadius: 23, backgroundColor: colors.ink },
  primaryText: { color: colors.yellow, fontWeight: '900' },
  error: { color: '#B71C1C', fontWeight: '700' },
  result: { gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  note: { padding: 12, borderRadius: 14, backgroundColor: '#FFF8E1', color: colors.ink },
  meal: { gap: 3, padding: 12, borderRadius: 14, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.line },
  mealName: { fontWeight: '800', color: colors.ink },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thumb: { width: 44, height: 44, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.cream },
});
