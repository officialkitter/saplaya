import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Speech from 'expo-speech';
import { API_URL } from '../lib/supabase';
import { getCustomerApiToken } from '../lib/customer-auth';
import { useCurrency } from '../lib/currency';
import { colors, radius } from '../theme';
import { PITCHES, REPLY_LANGUAGES, SPEEDS, STYLES, voiceScore, type AssistantPrefs } from '../lib/assistant-settings';
import { RemoveIcon } from './RemoveIcon';

export type AssistantPlan = {
  plan: 'standard' | 'pro';
  pro_until?: string | null;
  price_tzs: number;
  days: number;
  can_buy: boolean;
  limits: { messages: number; voice: number; images?: number } | null;
  used: { messages: number; voice: number; images?: number };
};
export type SettingsSection = 'plan' | 'voice' | 'personal' | 'privacy';

const SECTIONS: { id: SettingsSection; label: string; icon: string }[] = [
  { id: 'plan', label: 'Plan', icon: 'diamond-outline' },
  { id: 'voice', label: 'Voice', icon: 'mic-outline' },
  { id: 'personal', label: 'Personal', icon: 'person-outline' },
  { id: 'privacy', label: 'Privacy', icon: 'shield-checkmark-outline' },
];
const GOLD = '#C9A227';
export const PRO_BENEFITS = ['Unlimited chats, voice and photos', 'Smarter, more detailed answers with live web search', 'Hands-free: say “Saplaya” to start', 'Priority answers when it is busy'];

async function authed(path: string, init?: RequestInit) {
  const token = await getCustomerApiToken();
  return fetch(`${API_URL}${path}`, { ...init, headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${token}` } });
}

/** Saplaya Intelligence settings: plan, voice, personal touches and privacy. */
export default function AssistantSettings({ visible, initial = 'plan', onClose, prefs, onChange, plan, onGetPro, onClearChat, language }: {
  visible: boolean;
  initial?: SettingsSection;
  onClose: () => void;
  prefs: AssistantPrefs;
  onChange: (patch: Partial<AssistantPrefs>) => void;
  plan: AssistantPlan | null;
  onGetPro: () => void;
  onClearChat: () => void;
  language: string;
}) {
  const [section, setSection] = useState<SettingsSection>(initial);
  useEffect(() => { if (visible) setSection(initial); }, [initial, visible]);
  const isPro = plan?.plan === 'pro';
  const accent = isPro ? GOLD : colors.green;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[styles.root, isPro && { backgroundColor: '#0E1510' }]} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Text style={[styles.title, isPro && { color: '#F5E6B8' }]}>Saplaya Intelligence</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close settings" style={styles.iconButton}>
            <Ionicons name="close" size={24} color={isPro ? '#F5E6B8' : colors.ink} />
          </Pressable>
        </View>
        <View style={styles.tabs} accessibilityRole="tablist">
          {SECTIONS.map((item) => {
            const active = item.id === section;
            return (
              <Pressable key={item.id} onPress={() => setSection(item.id)} accessibilityRole="tab" accessibilityState={{ selected: active }} style={[styles.tab, active && { backgroundColor: accent }]}>
                <Ionicons name={item.icon as any} size={16} color={active ? (isPro ? '#0E1510' : colors.white) : isPro ? '#C8BFA0' : colors.muted} />
                <Text style={[styles.tabText, { color: active ? (isPro ? '#0E1510' : colors.white) : isPro ? '#C8BFA0' : colors.muted }]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {section === 'plan' && <PlanSection plan={plan} onGetPro={onGetPro} />}
          {section === 'voice' && <VoiceSection prefs={prefs} onChange={onChange} language={language} dark={isPro} />}
          {section === 'personal' && <PersonalSection prefs={prefs} onChange={onChange} dark={isPro} />}
          {section === 'privacy' && <PrivacySection onClearChat={onClearChat} dark={isPro} />}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function PlanSection({ plan, onGetPro }: { plan: AssistantPlan | null; onGetPro: () => void }) {
  const { formatPrice } = useCurrency();
  const [payments, setPayments] = useState<{ reference: string; amount: number; days: number; status: string; created_at: string }[] | null>(null);
  useEffect(() => {
    authed('/me/pro/payments').then((response) => (response.ok ? response.json() : null)).then((body) => setPayments(Array.isArray(body?.items) ? body.items : [])).catch(() => setPayments([]));
  }, []);
  if (!plan) return <ActivityIndicator color={colors.green} style={{ marginTop: 30 }} />;
  if (plan.plan === 'pro') {
    const until = plan.pro_until ? new Date(plan.pro_until) : null;
    const daysLeft = until ? Math.max(0, Math.ceil((until.getTime() - Date.now()) / 86_400_000)) : null;
    return (
      <View style={{ gap: 14 }}>
        <View style={styles.proCard}>
          <View style={styles.row}><Ionicons name="diamond" size={20} color={GOLD} /><Text style={styles.proTitle}>Saplaya Pro</Text></View>
          <Text style={styles.proLine}>Active{until ? ` until ${until.toLocaleDateString()}` : ''}{daysLeft !== null ? ` · ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left` : ''}</Text>
          {PRO_BENEFITS.map((benefit) => <View key={benefit} style={styles.row}><Ionicons name="checkmark-circle" size={16} color={GOLD} /><Text style={styles.proLine}>{benefit}</Text></View>)}
          {plan.can_buy && (
            <Pressable onPress={onGetPro} accessibilityRole="button" style={styles.goldButton}>
              <Text style={styles.goldButtonText}>Add {plan.days} more days · {formatPrice(plan.price_tzs)}</Text>
            </Pressable>
          )}
        </View>
        <Payments payments={payments} dark />
      </View>
    );
  }
  const limits = plan.limits;
  const meters = limits ? [
    { label: 'Messages', used: plan.used.messages, limit: limits.messages },
    { label: 'Voice', used: plan.used.voice, limit: limits.voice },
    ...(typeof limits.images === 'number' ? [{ label: 'Photos', used: plan.used.images ?? 0, limit: limits.images }] : []),
  ] : [];
  return (
    <View style={{ gap: 14 }}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Standard · today</Text>
        {meters.map((meter) => (
          <View key={meter.label} style={{ gap: 4 }}>
            <View style={styles.between}><Text style={styles.label}>{meter.label}</Text><Text style={styles.muted}>{Math.min(meter.used, meter.limit)} of {meter.limit}</Text></View>
            <View style={styles.meter}><View style={[styles.meterFill, { width: `${Math.min(100, (meter.used / Math.max(1, meter.limit)) * 100)}%` }]} /></View>
          </View>
        ))}
        <Text style={styles.muted}>Limits reset at midnight.</Text>
      </View>
      <View style={[styles.card, { borderColor: GOLD }]}>
        <View style={styles.row}><Ionicons name="diamond" size={18} color={GOLD} /><Text style={styles.cardTitle}>Saplaya Pro</Text></View>
        {PRO_BENEFITS.map((benefit) => <View key={benefit} style={styles.row}><Ionicons name="checkmark" size={16} color={colors.green} /><Text style={styles.text}>{benefit}</Text></View>)}
        <Text style={styles.muted}>{formatPrice(plan.price_tzs)} for {plan.days} days. It does not renew by itself.</Text>
        <Pressable onPress={onGetPro} accessibilityRole="button" style={styles.goldButton}><Text style={styles.goldButtonText}>Get Pro</Text></Pressable>
      </View>
      <Payments payments={payments} />
    </View>
  );
}

function Payments({ payments, dark }: { payments: { reference: string; amount: number; days: number; status: string; created_at: string }[] | null; dark?: boolean }) {
  const { formatPrice } = useCurrency();
  if (!payments?.length) return null;
  return (
    <View style={[styles.card, dark && styles.darkCard]}>
      <Text style={[styles.cardTitle, dark && { color: '#F5E6B8' }]}>Payments</Text>
      {payments.map((payment) => (
        <View key={payment.reference} style={styles.between}>
          <Text style={[styles.text, dark && { color: '#E8E2CF' }]}>{new Date(payment.created_at).toLocaleDateString()} · {payment.days} days</Text>
          <Text style={[styles.muted, payment.status === 'paid' && { color: dark ? GOLD : colors.green }]}>{formatPrice(payment.amount)} · {payment.status === 'paid' ? 'Paid' : payment.status === 'failed' ? 'Failed' : 'Pending'}</Text>
        </View>
      ))}
    </View>
  );
}

function Toggle({ label, hint, value, onChange, dark }: { label: string; hint?: string; value: boolean; onChange: (value: boolean) => void; dark?: boolean }) {
  return (
    <View style={styles.between}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.label, dark && { color: '#F5E6B8' }]}>{label}</Text>
        {hint ? <Text style={styles.muted}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: dark ? GOLD : colors.green, false: colors.line }} thumbColor={colors.white} accessibilityLabel={label} />
    </View>
  );
}

function Chips<T extends string | number>({ options, value, onChange, dark }: { options: { value: T; label: string }[]; value: T; onChange: (value: T) => void; dark?: boolean }) {
  return (
    <View style={styles.chips}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable key={String(option.value)} onPress={() => onChange(option.value)} accessibilityRole="radio" accessibilityState={{ selected: active }} style={[styles.chip, dark && styles.darkChip, active && { backgroundColor: dark ? GOLD : colors.green, borderColor: dark ? GOLD : colors.green }]}>
            <Text style={[styles.chipText, dark && { color: '#E8E2CF' }, active && { color: dark ? '#0E1510' : colors.white }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function VoiceSection({ prefs, onChange, language, dark }: { prefs: AssistantPrefs; onChange: (patch: Partial<AssistantPrefs>) => void; language: string; dark: boolean }) {
  const [voices, setVoices] = useState<Speech.Voice[] | null>(null);
  useEffect(() => { Speech.getAvailableVoicesAsync().then(setVoices).catch(() => setVoices([])); }, []);
  const base = language.toLowerCase().split(/[-_]/)[0] || 'en';
  const listed = useMemo(() => {
    const all = voices ?? [];
    const matching = all.filter((voice) => voice.language.toLowerCase().startsWith(base));
    return (matching.length ? matching : all.filter((voice) => voice.language.toLowerCase().startsWith('en')))
      .sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name))
      .slice(0, 14);
  }, [base, voices]);
  const preview = useCallback((identifier: string) => {
    Speech.stop();
    Speech.speak('Hello, I am Saplaya. What shall we cook today?', { voice: identifier || undefined, rate: prefs.rate, pitch: prefs.pitch, language: identifier ? undefined : language });
  }, [language, prefs.pitch, prefs.rate]);
  const card = [styles.card, dark && styles.darkCard];
  return (
    <View style={{ gap: 14 }}>
      <View style={card}>
        <Toggle dark={dark} label="Speak replies" value={prefs.speak} onChange={(speak) => onChange({ speak })} />
        <Toggle dark={dark} label="Hey Saplaya" hint="Listen for “Saplaya” while this screen is open" value={prefs.handsFree} onChange={(handsFree) => onChange({ handsFree })} />
        <Toggle dark={dark} label="Keep the conversation going" hint="Listen again after Saplaya asks a question" value={prefs.conversation} onChange={(conversation) => onChange({ conversation })} />
        <Toggle dark={dark} label="Vibration" value={prefs.haptics} onChange={(haptics) => onChange({ haptics })} />
      </View>
      <View style={card}>
        <Text style={[styles.label, dark && { color: '#F5E6B8' }]}>Speed</Text>
        <Chips dark={dark} options={SPEEDS.map((value) => ({ value, label: `${value}×` }))} value={prefs.rate} onChange={(rate) => onChange({ rate })} />
        <Text style={[styles.label, dark && { color: '#F5E6B8' }]}>Pitch</Text>
        <Chips dark={dark} options={PITCHES.map((value) => ({ value, label: value < 1 ? 'Deeper' : value > 1 ? 'Brighter' : 'Natural' }))} value={prefs.pitch} onChange={(pitch) => onChange({ pitch })} />
      </View>
      <View style={card}>
        <Text style={[styles.label, dark && { color: '#F5E6B8' }]}>Voice</Text>
        {voices === null ? <ActivityIndicator color={colors.green} /> : (
          [{ identifier: '', name: 'Best for my language', language: '', quality: '' } as unknown as Speech.Voice, ...listed].map((voice) => {
            const active = (prefs.voice || '') === voice.identifier;
            return (
              <View key={voice.identifier || 'auto'} style={styles.between}>
                <Pressable onPress={() => onChange({ voice: voice.identifier })} accessibilityRole="radio" accessibilityState={{ selected: active }} style={[styles.row, { flex: 1, minWidth: 0, paddingVertical: 6 }]}>
                  <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={18} color={dark ? GOLD : colors.green} />
                  <Text numberOfLines={1} style={[styles.text, dark && { color: '#E8E2CF' }, { flexShrink: 1 }]}>{voice.name}{voice.language ? ` · ${voice.language}` : ''}</Text>
                </Pressable>
                <Pressable onPress={() => preview(voice.identifier)} accessibilityRole="button" accessibilityLabel={`Play ${voice.name}`} style={styles.iconButton}>
                  <Ionicons name="play-circle-outline" size={22} color={dark ? GOLD : colors.green} />
                </Pressable>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

function PersonalSection({ prefs, onChange, dark }: { prefs: AssistantPrefs; onChange: (patch: Partial<AssistantPrefs>) => void; dark: boolean }) {
  const card = [styles.card, dark && styles.darkCard];
  const label = [styles.label, dark && { color: '#F5E6B8' }];
  const input = [styles.input, dark && styles.darkInput];
  return (
    <View style={{ gap: 14 }}>
      <View style={card}>
        <Text style={label}>What should Saplaya call you?</Text>
        <TextInput value={prefs.nickname} onChangeText={(nickname) => onChange({ nickname: nickname.slice(0, 40) })} placeholder="Your name or nickname" placeholderTextColor={colors.muted} style={input} accessibilityLabel="Nickname" />
        <Text style={label}>What should Saplaya know about you?</Text>
        <TextInput value={prefs.about} onChangeText={(about) => onChange({ about: about.slice(0, 400) })} placeholder="For example: family of five, no pork, we cook on gas" placeholderTextColor={colors.muted} multiline style={[input, { minHeight: 90, textAlignVertical: 'top' }]} accessibilityLabel="About you" />
        <Text style={styles.muted}>{prefs.about.length}/400</Text>
      </View>
      <View style={card}>
        <Text style={label}>Answer length</Text>
        <Chips dark={dark} options={STYLES} value={prefs.style} onChange={(style) => onChange({ style })} />
        <Text style={label}>Reply language</Text>
        <Chips dark={dark} options={REPLY_LANGUAGES.map((option) => ({ value: option.code, label: option.label }))} value={prefs.replyLanguage} onChange={(replyLanguage) => onChange({ replyLanguage })} />
      </View>
      <View style={card}>
        <Toggle dark={dark} label="Memory" hint="Remember what you tell Saplaya, like favourite foods, across chats" value={prefs.memory} onChange={(memory) => onChange({ memory })} />
      </View>
    </View>
  );
}

/** Deletes on the second tap, so nothing goes by accident. */
function BinButton({ label, onConfirm, dark }: { label: string; onConfirm: () => Promise<void> | void; dark?: boolean }) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <Pressable
      onPress={async () => {
        if (!armed) { setArmed(true); return; }
        setBusy(true);
        try { await onConfirm(); } finally { setBusy(false); setArmed(false); }
      }}
      accessibilityRole="button"
      accessibilityLabel={armed ? `Tap again to delete ${label}` : `Delete ${label}`}
      style={[styles.bin, armed && { backgroundColor: '#C62828' }]}
    >
      {busy ? <ActivityIndicator size="small" color={colors.white} /> : <RemoveIcon size={19} color={armed ? colors.white : dark ? '#FF8A80' : '#B71C1C'} />}
      {armed && <Text style={styles.binText}>Delete</Text>}
    </Pressable>
  );
}

function PrivacySection({ onClearChat, dark }: { onClearChat: () => void; dark: boolean }) {
  const [items, setItems] = useState<{ key: string; value: string }[] | null>(null);
  const load = useCallback(() => {
    authed('/me/assistant/memory').then((response) => (response.ok ? response.json() : null)).then((body) => setItems(Array.isArray(body?.items) ? body.items : [])).catch(() => setItems([]));
  }, []);
  useEffect(load, [load]);
  const remove = async (path: string) => { await authed(path, { method: 'DELETE' }).catch(() => null); };
  const card = [styles.card, dark && styles.darkCard];
  const Row = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
    <View style={styles.between}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.label, dark && { color: '#F5E6B8' }]} numberOfLines={1}>{label}</Text>
        {hint ? <Text style={styles.muted} numberOfLines={2}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      <View style={card}>
        <Row label="This chat" hint="Clears the conversation on screen"><BinButton dark={dark} label="this chat" onConfirm={onClearChat} /></Row>
        <Row label="Chat history" hint="Conversations kept for 30 days"><BinButton dark={dark} label="chat history" onConfirm={async () => { await remove('/me/assistant/sessions'); onClearChat(); }} /></Row>
      </View>
      <View style={card}>
        <Text style={[styles.cardTitle, dark && { color: '#F5E6B8' }]}>What Saplaya remembers</Text>
        {items === null ? <ActivityIndicator color={colors.green} /> : items.length === 0 ? <Text style={styles.muted}>Nothing saved.</Text> : items.map((item) => (
          <Row key={item.key} label={item.key.replace(/_/g, ' ')} hint={item.value}>
            <BinButton dark={dark} label={item.key} onConfirm={async () => { await remove(`/me/assistant/memory/${encodeURIComponent(item.key)}`); setItems((current) => (current ?? []).filter((entry) => entry.key !== item.key)); }} />
          </Row>
        ))}
      </View>
      <View style={card}>
        <Row label="All Saplaya data" hint="Chats and saved preferences"><BinButton dark={dark} label="all Saplaya data" onConfirm={async () => { await remove('/me/assistant/memory'); onClearChat(); setItems([]); }} /></Row>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  title: { flex: 1, fontSize: 20, fontWeight: '900', color: colors.ink },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  tabs: { flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingBottom: 8 },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 40, borderRadius: 20 },
  tabText: { fontWeight: '800', fontSize: 13 },
  body: { padding: 14, paddingBottom: 40 },
  card: { gap: 10, padding: 14, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white },
  darkCard: { backgroundColor: '#172119', borderColor: '#2E3A2F' },
  cardTitle: { fontWeight: '900', fontSize: 16, color: colors.ink },
  label: { fontWeight: '800', color: colors.ink, fontSize: 15 },
  text: { color: colors.ink, fontWeight: '600', flexShrink: 1 },
  muted: { color: colors.muted, fontWeight: '600', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  meter: { height: 8, borderRadius: 4, backgroundColor: '#E8F5E9', overflow: 'hidden' },
  meterFill: { height: 8, borderRadius: 4, backgroundColor: colors.green },
  proCard: { gap: 10, padding: 18, borderRadius: radius.lg, borderWidth: 1.5, borderColor: GOLD, backgroundColor: '#172119' },
  proTitle: { fontSize: 20, fontWeight: '900', color: '#F5E6B8' },
  proLine: { color: '#E8E2CF', fontWeight: '600', flexShrink: 1 },
  goldButton: { minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: GOLD, paddingHorizontal: 16 },
  goldButtonText: { color: '#0E1510', fontWeight: '900' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white },
  darkChip: { backgroundColor: '#0E1510', borderColor: '#2E3A2F' },
  chipText: { fontWeight: '800', color: colors.ink, fontSize: 13 },
  input: { minHeight: 46, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white, fontSize: 15, color: colors.ink },
  darkInput: { backgroundColor: '#0E1510', borderColor: '#2E3A2F', color: '#F5E6B8' },
  bin: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 40, height: 40, paddingHorizontal: 10, borderRadius: 20, justifyContent: 'center' },
  binText: { color: colors.white, fontWeight: '900' },
});
