import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { fetch as streamingFetch } from 'expo/fetch';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import IntelligenceMark from '../components/IntelligenceMark';
import { API_URL } from '../lib/supabase';
import { getCustomerApiToken } from '../lib/customer-auth';
import { useDeliveryPlace } from '../lib/location';
import { useCurrency } from '../lib/currency';
import { useStore } from '../store/StoreContext';
import { colors, radius } from '../theme';
import type { Product } from '../types';
import { assistantLanguage, isAssistantProduct, readServerEvents, speechRegion, takeSentences, WAKE_WORD } from '../lib/assistant';
import { labeledName } from '../lib/variants';

type ConfirmCard = { lines: { name: string; qty: number; unit: string; line_total: number }[]; subtotal: number; delivery_fee: number; amount: number };
type Entry =
  | { id: number; kind: 'user'; text: string }
  | { id: number; kind: 'assistant'; text: string }
  | { id: number; kind: 'error'; text: string }
  | { id: number; kind: 'confirm'; card: ConfirmCard }
  | { id: number; kind: 'handoff'; email: string; phone: string };
type NewEntry = Entry extends infer E ? (E extends unknown ? Omit<E, 'id'> : never) : never;
type Tier = { id: 'standard' | 'pro'; name: string; available: boolean; coming_soon?: boolean };

const NAME = 'Saplaya';
const SESSION_KEY = 'saplaya.assistant.session';
const PREFS_KEY = 'saplaya.assistant.prefs';
const SUGGESTIONS = ['Plan a week of meals under TZS 50,000', 'Which fruits are rich in vitamin C?', 'What can I cook with beans?'];

/** Saplaya Intelligence on the phone: type or talk in any language, hear the answer, shop by voice. */
export default function AssistantScreen({ navigation }: any) {
  const store = useStore();
  const place = useDeliveryPlace();
  const { formatPrice } = useCurrency();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const [interim, setInterim] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speak, setSpeak] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [tierNote, setTierNote] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [micProblem, setMicProblem] = useState<string | null>(null);
  const nextId = useRef(1);
  const scrollRef = useRef<ScrollView>(null);
  const abortRef = useRef<AbortController | null>(null);
  const languageRef = useRef<string | null>(null);
  const modeRef = useRef<'idle' | 'command' | 'wake'>('idle');
  const finalTextRef = useRef('');
  const followUpRef = useRef(false);
  const speechQueue = useRef(0);
  const voiceRef = useRef<Record<string, string | undefined>>({});
  const mounted = useRef(true);
  const canListen = Platform.OS !== 'web' || ExpoSpeechRecognitionModule.isRecognitionAvailable();

  useEffect(() => {
    mounted.current = true;
    fetch(`${API_URL}/assistant/status`).then((response) => response.json()).then((body) => {
      if (!mounted.current) return;
      setAvailable(body?.available === true);
      if (Array.isArray(body?.tiers)) setTiers(body.tiers);
    }).catch(() => { if (mounted.current) setAvailable(false); });
    AsyncStorage.getItem(PREFS_KEY).then((raw) => {
      const prefs = raw ? JSON.parse(raw) : {};
      if (prefs.speak === false) setSpeak(false);
      if (prefs.handsFree === true) setHandsFree(true);
      if (typeof prefs.lang === 'string') languageRef.current = prefs.lang;
    }).catch(() => {});
    // A composed British male voice for English where the phone has one.
    Speech.getAvailableVoicesAsync().then((voices) => {
      const english = voices.filter((voice) => /^en[-_]GB/i.test(voice.language));
      const male = english.find((voice) => /daniel|arthur|oliver|gbd|gbb|rjs|male/i.test(`${voice.identifier} ${voice.name}`) && !/female/i.test(`${voice.identifier} ${voice.name}`));
      voiceRef.current.en = (male ?? english[0])?.identifier;
    }).catch(() => {});
    return () => {
      mounted.current = false;
      abortRef.current?.abort();
      Speech.stop();
      try { ExpoSpeechRecognitionModule.abort(); } catch { /* not running */ }
    };
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(PREFS_KEY, JSON.stringify({ speak, handsFree, lang: languageRef.current ?? undefined })).catch(() => {});
  }, [speak, handsFree]);

  const push = useCallback((entry: NewEntry) => {
    const id = nextId.current++;
    setEntries((current) => [...current, { ...entry, id } as Entry]);
    return id;
  }, []);

  const stopSpeaking = useCallback(() => {
    Speech.stop();
    speechQueue.current = 0;
    setSpeaking(false);
  }, []);

  const say = useCallback((sentence: string) => {
    if (!speak || !sentence) return;
    const language = languageRef.current ?? assistantLanguage();
    const english = language.toLowerCase().startsWith('en');
    speechQueue.current += 1;
    setSpeaking(true);
    const finished = () => {
      speechQueue.current = Math.max(0, speechQueue.current - 1);
      if (speechQueue.current === 0 && mounted.current) setSpeaking(false);
    };
    Speech.speak(sentence, {
      language: english ? 'en-GB' : speechRegion(language),
      voice: english ? voiceRef.current.en : undefined,
      rate: 1.0,
      pitch: english ? 0.92 : 1,
      onDone: finished,
      onStopped: finished,
      onError: finished,
    });
  }, [speak]);

  const applyAction = useCallback((action: any) => {
    if (action?.type === 'add' && isAssistantProduct(action.product)) {
      store.add(action.product as Product, Number(action.qty));
    } else if (action?.type === 'set_quantity' && typeof action.product_id === 'string') {
      store.setQty(action.product_id, Number(action.qty));
    } else if (action?.type === 'checkout') {
      navigation.navigate('Checkout');
    } else if (action?.type === 'handoff') {
      push({ kind: 'handoff', email: String(action.email ?? ''), phone: String(action.phone ?? '') });
    }
  }, [navigation, push, store]);

  const send = useCallback(async (raw: string, viaVoice = false) => {
    const text = raw.trim();
    if (!text || busy) return;
    stopSpeaking();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    followUpRef.current = false;
    setDraft('');
    setInterim('');
    setBusy(true);
    const userEntry = push({ kind: 'user', text });
    let replyId: number | null = null;
    let replyText = '';
    let speechBuffer = '';
    const appendReply = (delta: string) => {
      replyText += delta;
      if (replyId === null) {
        replyId = push({ kind: 'assistant', text: delta.trimStart() });
      } else {
        const id = replyId;
        setEntries((current) => current.map((entry) => (entry.id === id && entry.kind === 'assistant' ? { ...entry, text: entry.text + delta } : entry)));
      }
      speechBuffer += delta;
      const [sentences, rest] = takeSentences(speechBuffer);
      speechBuffer = rest;
      sentences.forEach(say);
    };
    try {
      const token = await getCustomerApiToken();
      const sessionId = await AsyncStorage.getItem(SESSION_KEY);
      const response = await streamingFetch(`${API_URL}/assistant/turn`, {
        method: 'POST',
        signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          text,
          language: assistantLanguage(),
          place: place.approximate ? undefined : place.label.slice(0, 160),
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || undefined,
          memory: false,
          tier: 'standard',
          session_id: sessionId ?? undefined,
          basket: store.lines.map((line) => ({ product_id: line.product.id, qty: line.qty, name: labeledName(line.product), unit: line.product.unit })),
        }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? `${NAME} is not available right now.`);
      }
      await readServerEvents(response.body, (event, data) => {
        if (event === 'heard' && typeof data.text === 'string') {
          setEntries((current) => current.map((entry) => (entry.id === userEntry && entry.kind === 'user' ? { ...entry, text: data.text } : entry)));
        } else if (event === 'lang' && typeof data.language === 'string') {
          languageRef.current = data.language;
          AsyncStorage.setItem(PREFS_KEY, JSON.stringify({ speak, handsFree, lang: data.language })).catch(() => {});
        } else if (event === 'text') {
          appendReply(String(data.delta ?? ''));
        } else if (event === 'action') {
          applyAction(data);
        } else if (event === 'confirm') {
          push({ kind: 'confirm', card: data as ConfirmCard });
        } else if (event === 'error') {
          push({ kind: 'error', text: String(data.error) });
        } else if (event === 'done' && typeof data.session_id === 'string') {
          void AsyncStorage.setItem(SESSION_KEY, data.session_id);
        }
      });
      if (speechBuffer.trim()) say(speechBuffer.trim());
      // When Saplaya asks a question by voice, listen for the answer once it stops speaking.
      followUpRef.current = viaVoice && /[?？]\s*$/.test(replyText.trim());
    } catch (error) {
      if (!controller.signal.aborted) push({ kind: 'error', text: error instanceof Error ? error.message : 'Something went wrong.' });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  }, [applyAction, busy, handsFree, place.approximate, place.label, push, say, speak, stopSpeaking, store.lines]);

  /* ---------------------------------------------------------------- voice */

  const listenLanguage = useCallback(() => speechRegion(languageRef.current ?? assistantLanguage()), []);

  const ensureMic = useCallback(async () => {
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      setMicProblem('Allow the microphone in your phone settings to talk to Saplaya.');
      return false;
    }
    setMicProblem(null);
    return true;
  }, []);

  const startListening = useCallback(async () => {
    stopSpeaking();
    abortRef.current?.abort();
    if (!(await ensureMic())) return;
    try { ExpoSpeechRecognitionModule.abort(); } catch { /* idle */ }
    modeRef.current = 'command';
    finalTextRef.current = '';
    setListening(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    ExpoSpeechRecognitionModule.start({ lang: listenLanguage(), interimResults: true, continuous: false });
  }, [ensureMic, listenLanguage, stopSpeaking]);

  const startWake = useCallback(async () => {
    if (!(await ensureMic())) { setHandsFree(false); return; }
    modeRef.current = 'wake';
    ExpoSpeechRecognitionModule.start({ lang: listenLanguage(), interimResults: true, continuous: true });
  }, [ensureMic, listenLanguage]);

  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results[0]?.transcript ?? '';
    if (modeRef.current === 'command') {
      if (event.isFinal) finalTextRef.current = transcript;
      setInterim(transcript);
    } else if (modeRef.current === 'wake') {
      const match = WAKE_WORD.exec(transcript);
      if (!match) return;
      const request = transcript.slice(match.index + match[0].length).trim();
      if (request && !event.isFinal) return;
      modeRef.current = 'idle';
      try { ExpoSpeechRecognitionModule.abort(); } catch { /* idle */ }
      if (request.length > 1) void send(request, true);
      else void startListening();
    }
  });

  useSpeechRecognitionEvent('end', () => {
    const mode = modeRef.current;
    modeRef.current = 'idle';
    if (mode === 'command') {
      setListening(false);
      setInterim('');
      const heard = finalTextRef.current.trim();
      finalTextRef.current = '';
      if (heard) void send(heard, true);
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      setMicProblem('Allow the microphone in your phone settings to talk to Saplaya.');
      setHandsFree(false);
    }
    if (modeRef.current === 'command') setListening(false);
  });

  // Conversation: listen for the answer to a spoken question once Saplaya has finished.
  useEffect(() => {
    if (busy || speaking || listening || !followUpRef.current) return;
    followUpRef.current = false;
    void startListening();
  }, [busy, listening, speaking, startListening]);

  // Hands-free: while this screen is open and Saplaya is idle, listen for "Saplaya".
  useEffect(() => {
    if (!handsFree || !canListen || busy || speaking || listening) return undefined;
    const timer = setTimeout(() => { void startWake(); }, 400);
    return () => {
      clearTimeout(timer);
      if (modeRef.current === 'wake') {
        modeRef.current = 'idle';
        try { ExpoSpeechRecognitionModule.abort(); } catch { /* idle */ }
      }
    };
  }, [busy, canListen, handsFree, listening, speaking, startWake, entries.length]);

  const toggleMic = () => {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    void startListening();
  };

  const forget = async () => {
    stopSpeaking();
    abortRef.current?.abort();
    try {
      const token = await getCustomerApiToken();
      await fetch(`${API_URL}/me/assistant/memory`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    } catch { /* cleared on the phone either way */ }
    await AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
    setEntries([]);
  };

  /* --------------------------------------------------------------- render */

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <IntelligenceMark size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title}>{NAME}</Text>
          <Text numberOfLines={1} style={styles.subtitle}>{listening ? 'Listening…' : busy ? 'Thinking…' : speaking ? 'Speaking…' : handsFree ? 'Say “Saplaya” to start' : 'Ask in any language'}</Text>
        </View>
        {tiers.length > 1 && (
          <Pressable onPress={() => setTierNote((value) => !value)} accessibilityRole="button" accessibilityLabel="Saplaya Pro" style={styles.pro}>
            <Text style={styles.proText}>PRO</Text>
          </Pressable>
        )}
        <Pressable onPress={() => { if (speak) stopSpeaking(); setSpeak((value) => !value); }} accessibilityRole="switch" accessibilityState={{ checked: speak }} accessibilityLabel="Speak replies" style={styles.iconButton}>
          <Ionicons name={speak ? 'volume-high' : 'volume-mute'} size={22} color={colors.green} />
        </Pressable>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={`Close ${NAME}`} style={styles.iconButton}>
          <Ionicons name="close" size={24} color={colors.ink} />
        </Pressable>
      </View>
      {tierNote && <Text style={styles.note}>Pro is coming soon.</Text>}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.messages}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        >
          {available === false && <Text style={styles.error}>{NAME} is not available right now. Please try again later.</Text>}
          {entries.length === 0 && available !== false && (
            <View style={styles.empty}>
              <IntelligenceMark size={64} />
              <Text style={styles.emptyTitle}>How can I help?</Text>
              {SUGGESTIONS.map((suggestion) => (
                <Pressable key={suggestion} onPress={() => void send(suggestion)} style={styles.suggestion} accessibilityRole="button">
                  <Text style={styles.suggestionText}>{suggestion}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {entries.map((entry) => {
            if (entry.kind === 'user') return <View key={entry.id} style={[styles.bubble, styles.userBubble]}><Text style={styles.userText}>{entry.text}</Text></View>;
            if (entry.kind === 'assistant') return <View key={entry.id} style={[styles.bubble, styles.botBubble]}><Text style={styles.botText}>{entry.text}</Text></View>;
            if (entry.kind === 'error') return <Text key={entry.id} style={styles.error}>{entry.text}</Text>;
            if (entry.kind === 'handoff') {
              return (
                <View key={entry.id} style={styles.card}>
                  <Text style={styles.cardTitle}>Talk to the Saplaya team</Text>
                  <View style={styles.row}>
                    {entry.phone ? <Pressable onPress={() => void Linking.openURL(`tel:${entry.phone}`)} style={styles.cardButton}><Ionicons name="call" size={16} color={colors.white} /><Text style={styles.cardButtonText}>Call</Text></Pressable> : null}
                    {entry.email ? <Pressable onPress={() => void Linking.openURL(`mailto:${entry.email}`)} style={styles.cardButton}><Ionicons name="mail" size={16} color={colors.white} /><Text style={styles.cardButtonText}>Email</Text></Pressable> : null}
                  </View>
                </View>
              );
            }
            return (
              <View key={entry.id} style={styles.card}>
                <Text style={styles.cardTitle}>Your order</Text>
                {entry.card.lines.map((line, index) => (
                  <View key={index} style={styles.cardLine}>
                    <Text style={styles.cardLineText} numberOfLines={2}>{line.qty} {line.unit} {line.name}</Text>
                    <Text style={styles.cardLineText}>{formatPrice(line.line_total)}</Text>
                  </View>
                ))}
                <View style={styles.cardLine}><Text style={styles.cardMuted}>Delivery</Text><Text style={styles.cardMuted}>{formatPrice(entry.card.delivery_fee)}</Text></View>
                <View style={styles.cardLine}><Text style={styles.cardTotal}>Total</Text><Text style={styles.cardTotal}>{formatPrice(entry.card.amount)}</Text></View>
                <Pressable onPress={() => navigation.navigate('Checkout')} style={[styles.cardButton, { alignSelf: 'stretch', justifyContent: 'center' }]} accessibilityRole="button">
                  <Ionicons name="checkmark" size={18} color={colors.white} />
                  <Text style={styles.cardButtonText}>Continue to checkout</Text>
                </Pressable>
              </View>
            );
          })}
          {(listening && interim) ? <View style={[styles.bubble, styles.userBubble, { opacity: 0.7 }]}><Text style={styles.userText}>{interim}</Text></View> : null}
          {busy && <ActivityIndicator color={colors.green} style={{ marginTop: 8, alignSelf: 'flex-start' }} />}
          {micProblem && <Text style={styles.error}>{micProblem}</Text>}
        </ScrollView>

        <View style={styles.toolbar}>
          {canListen && (
            <Pressable onPress={() => setHandsFree((value) => !value)} accessibilityRole="switch" accessibilityState={{ checked: handsFree }} accessibilityLabel="Hands-free: listen for Saplaya" style={[styles.smallToggle, handsFree && styles.smallToggleOn]}>
              <Ionicons name={handsFree ? 'ear' : 'ear-outline'} size={16} color={handsFree ? colors.white : colors.green} />
              <Text style={[styles.smallToggleText, handsFree && { color: colors.white }]}>Hands-free</Text>
            </Pressable>
          )}
          {entries.length > 0 && (
            <Pressable onPress={() => void forget()} accessibilityRole="button" style={styles.smallToggle}>
              <Ionicons name="trash-outline" size={16} color={colors.muted} />
              <Text style={[styles.smallToggleText, { color: colors.muted }]}>Clear</Text>
            </Pressable>
          )}
        </View>
        <View style={styles.composer}>
          {canListen && (
            <Pressable onPress={toggleMic} accessibilityRole="button" accessibilityLabel={listening ? 'Stop listening' : 'Talk to Saplaya'} style={[styles.mic, listening && { backgroundColor: colors.green }]}>
              <Ionicons name={listening ? 'stop' : 'mic'} size={24} color={listening ? colors.white : colors.ink} />
            </Pressable>
          )}
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={`Message ${NAME}`}
            placeholderTextColor={colors.muted}
            style={styles.input}
            multiline
            maxLength={1000}
            accessibilityLabel={`Message ${NAME}`}
          />
          <Pressable onPress={() => void send(draft)} disabled={!draft.trim() || busy} accessibilityRole="button" accessibilityLabel="Send" style={[styles.send, (!draft.trim() || busy) && { opacity: 0.4 }]}>
            <Ionicons name="send" size={20} color={colors.white} />
          </Pressable>
        </View>
        <Text style={styles.privacy}>Saplaya sees your basket and delivery area to help you shop. It never asks for a PIN or card number.</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: colors.yellow, backgroundColor: colors.white },
  title: { fontSize: 19, fontWeight: '900', color: colors.ink },
  subtitle: { fontSize: 12, fontWeight: '700', color: colors.muted },
  pro: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#1B5E20', borderWidth: 1, borderColor: colors.yellow },
  proText: { color: colors.yellow, fontWeight: '900', fontSize: 11, letterSpacing: 2.5 },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  note: { textAlign: 'center', paddingVertical: 6, backgroundColor: '#FFF8D6', color: colors.ink, fontWeight: '700', fontSize: 13 },
  messages: { padding: 14, gap: 10, flexGrow: 1 },
  empty: { alignItems: 'center', gap: 10, paddingTop: 30 },
  emptyTitle: { fontSize: 20, fontWeight: '900', color: colors.ink, marginBottom: 6 },
  suggestion: { alignSelf: 'stretch', paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.yellow, backgroundColor: colors.white },
  suggestionText: { fontWeight: '700', color: colors.ink },
  bubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  userBubble: { alignSelf: 'flex-end', backgroundColor: colors.green, borderBottomRightRadius: 6 },
  botBubble: { alignSelf: 'flex-start', backgroundColor: '#FFF8D6', borderBottomLeftRadius: 6 },
  userText: { color: colors.white, fontSize: 15, lineHeight: 21 },
  botText: { color: colors.ink, fontSize: 15, lineHeight: 22 },
  error: { color: '#B71C1C', fontWeight: '700', fontSize: 14 },
  card: { alignSelf: 'stretch', gap: 8, padding: 14, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.yellow, backgroundColor: colors.white },
  cardTitle: { fontWeight: '900', fontSize: 16, color: colors.ink },
  cardLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  cardLineText: { flexShrink: 1, color: colors.ink, fontWeight: '600' },
  cardMuted: { color: colors.muted, fontWeight: '600' },
  cardTotal: { color: colors.ink, fontWeight: '900', fontSize: 16 },
  row: { flexDirection: 'row', gap: 8 },
  cardButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.green },
  cardButtonText: { color: colors.white, fontWeight: '900' },
  toolbar: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 6 },
  smallToggle: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, minHeight: 34, borderRadius: 17, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white },
  smallToggleOn: { backgroundColor: colors.green, borderColor: colors.green },
  smallToggleText: { fontWeight: '800', fontSize: 12, color: colors.green },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  mic: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 48, maxHeight: 120, paddingHorizontal: 14, paddingTop: 13, paddingBottom: 13, borderRadius: 24, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white, fontSize: 15, color: colors.ink },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  privacy: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4, fontSize: 11, color: colors.muted, textAlign: 'center' },
});
