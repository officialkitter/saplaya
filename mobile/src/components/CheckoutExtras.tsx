import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Icon } from './Icon';
import { colors, glassSoft } from '../theme';
import { LocationProblem, openLocationSettings, readShopperPin, type ShopperPin } from '../lib/location';
import type { CheckoutQuote } from '../lib/api';

export type ShopperPinState =
  | { status: 'reading' }
  | { status: 'ready'; pin: ShopperPin }
  | { status: 'failed'; message: string; blocked: boolean };

/**
 * Reads where the phone is as soon as checkout opens. Every order carries this pin, so the
 * team can reach the shopper as well as the delivery place, even when ordering for someone else.
 */
export function useShopperPin() {
  const [state, setState] = useState<ShopperPinState>({ status: 'reading' });
  const read = useCallback(async (): Promise<ShopperPin | null> => {
    setState({ status: 'reading' });
    try {
      const pin = await readShopperPin();
      setState({ status: 'ready', pin });
      return pin;
    } catch (error) {
      const blocked = error instanceof LocationProblem && (error.reason === 'blocked' || error.reason === 'services_off');
      setState({
        status: 'failed',
        blocked,
        message: error instanceof LocationProblem ? error.message.replace(', or search your address instead', '').replace(' or search your address.', '.') : 'Could not read where this phone is.',
      });
      return null;
    }
  }, []);
  useEffect(() => { void read(); }, [read]);
  return { state, read, pin: state.status === 'ready' ? state.pin : null };
}

export function ShopperPinRow({ state, onRetry, accent }: { state: ShopperPinState; onRetry: () => void; accent: string }) {
  const ready = state.status === 'ready';
  return (
    <View style={[styles.card, glassSoft, !ready && state.status === 'failed' && styles.cardWarn]}>
      <View style={[styles.badge, { backgroundColor: ready ? '#E8F5E9' : '#FFF3E0' }]}>
        {state.status === 'reading'
          ? <ActivityIndicator size="small" color={accent} />
          : <Icon name={ready ? 'checkmark-circle' : 'phone-portrait-outline'} size={20} color={ready ? colors.green : '#A15C00'} />}
      </View>
      <View style={styles.body}>
        <Text style={styles.title}>You are here</Text>
        <Text style={styles.hint}>
          {state.status === 'reading' && 'Reading where this phone is...'}
          {ready && `Shared with the order${state.pin.accuracy ? `, within about ${state.pin.accuracy < 1000 ? `${state.pin.accuracy} m` : `${(state.pin.accuracy / 1000).toFixed(1)} km`}` : ''}. Only Saplaya staff see it.`}
          {state.status === 'failed' && `${state.message} Every order needs it, so we can reach you.`}
        </Text>
      </View>
      {state.status === 'failed' && (
        <Pressable onPress={state.blocked ? openLocationSettings : onRetry} style={[styles.action, { backgroundColor: accent }]} accessibilityRole="button">
          <Text style={styles.actionText}>{state.blocked ? 'Settings' : 'Allow'}</Text>
        </Pressable>
      )}
      {ready && (
        <Pressable onPress={onRetry} hitSlop={8} accessibilityLabel="Read my location again">
          <Icon name="locate-outline" size={20} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
}

/** One promo code per order. The server checks it on every quote and again inside the order. */
export function PromoField({ applied, quote, loading, onApply, onRemove, accent, disabled }: {
  applied: string;
  quote: CheckoutQuote | null;
  loading: boolean;
  onApply: (code: string) => void;
  onRemove: () => void;
  accent: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(Boolean(applied));
  const [text, setText] = useState(applied);
  useEffect(() => { setText(applied); }, [applied]);
  const promo = quote?.promo ?? null;
  const ok = Boolean(applied && promo && !promo.error && promo.code === applied);
  const problem = applied && promo?.error ? promo.error : '';

  if (!open && !applied) {
    return (
      <Pressable onPress={() => setOpen(true)} disabled={disabled} style={styles.link} accessibilityRole="button">
        <Icon name="pricetag-outline" size={18} color={accent} />
        <Text style={[styles.linkText, { color: accent }]}>Have a promo code?</Text>
      </Pressable>
    );
  }

  if (applied && (ok || loading)) {
    return (
      <View style={[styles.card, glassSoft, ok && styles.cardOk]}>
        <View style={[styles.badge, { backgroundColor: '#FFF8E1' }]}><Icon name="pricetag-outline" size={20} color={colors.green} /></View>
        <View style={styles.body}>
          <Text style={styles.code}>{applied}</Text>
          <Text style={styles.hint}>{loading ? 'Checking the code...' : promo?.title || 'Code applied'}</Text>
        </View>
        {ok && (promo?.discount ?? 0) > 0 && <Text style={styles.saving}>-{(promo!.discount ?? 0).toLocaleString('en-US')}</Text>}
        <Pressable onPress={onRemove} disabled={disabled} hitSlop={8} accessibilityLabel={`Remove promo code ${applied}`}>
          <Icon name="close-circle" size={22} color="#C62828" />
        </Pressable>
      </View>
    );
  }

  const submit = () => {
    const code = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length >= 3) onApply(code);
  };
  return (
    <View style={styles.wrap}>
      <View style={styles.inputRow}>
        <TextInput
          value={text}
          onChangeText={(value) => setText(value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20))}
          placeholder="Promo code"
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={submit}
          editable={!disabled}
          style={styles.input}
          accessibilityLabel="Promo code"
        />
        <Pressable onPress={submit} disabled={disabled || text.length < 3} style={[styles.apply, { backgroundColor: accent }, (disabled || text.length < 3) && styles.dim]} accessibilityRole="button">
          <Text style={styles.actionText}>Apply</Text>
        </Pressable>
      </View>
      {problem.length > 0 && <Text style={styles.problem}>{problem}</Text>}
      {applied && problem && (
        <Pressable onPress={onRemove} hitSlop={6}><Text style={styles.hint}>Continue without a code</Text></Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, marginBottom: 12, borderWidth: 1, borderColor: colors.line },
  cardWarn: { borderColor: '#FFB74D', backgroundColor: '#FFF8E1' },
  cardOk: { borderColor: '#A5D6A7' },
  badge: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  title: { color: colors.ink, fontSize: 15, fontWeight: '900' },
  code: { color: colors.green, fontSize: 16, fontWeight: '900', letterSpacing: 2 },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  saving: { color: colors.green, fontSize: 15, fontWeight: '900' },
  action: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  actionText: { color: colors.white, fontSize: 13, fontWeight: '900' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, marginBottom: 6 },
  linkText: { fontSize: 15, fontWeight: '900' },
  wrap: { marginBottom: 12 },
  inputRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, paddingHorizontal: 14, fontSize: 16, fontWeight: '800', letterSpacing: 2, color: colors.ink },
  apply: { minHeight: 46, paddingHorizontal: 18, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.5 },
  problem: { color: '#A15C00', fontWeight: '700', marginTop: 6 },
});
