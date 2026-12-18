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
  | { id: number; kind: 'handoff'; email: string; phone: string }
  | { id: number; kind: 'upgrade'; text: string };
type NewEntry = Entry extends infer E ? (E extends unknown ? Omit<E, 'id'> : never) : never;
type Tier = { id: 'standard' | 'pro'; name: string; available: boolean };
type Plan = { plan: 'standard' | 'pro'; price_tzs: number; days: number; can_buy: boolean; limits: { messages: number; voice: number } | null; used: { messages: number; voice: number } };

const NAME = 'Saplaya';
const SESSION_KEY = 'saplaya.assistant.session';
const PREFS_KEY = 'saplaya.assistant.prefs';
const SUGGESTIONS = ['Plan a week of meals under TZS 50,000', 'Which fruits are rich in vitamin C?', 'What can I cook with beans?', 'Build me a basket for TZS 10,000'];
const PRO_FEATURES = ['Unlimited chats and voice', 'Smarter, more detailed answers', 'Hands-free: say “Saplaya” to start'];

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
  const [plan, setPlan] = useState<Plan | null>(null);
  const [tier, setTier] = useState<'standard' | 'pro'>('standard');
  const [menuOpen, setMenuOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [payPhone, setPayPhone] = useState('');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');
  const [available, setAvailable] = useState<boolean | null>(null);
  const [micProblem, setMicProblem] = useState<string | null>(null);
  const nextId = useRef(1);
  const scrollRef = useRef<ScrollView>(null);
  const abortRef = useRef<AbortController | null>(null);
  const languageRef = useRef<string | null>(null);
  const modeRef = useRef<'idle' | 'command' | 'wake'>('idle');
  /** Restarts wake listening after the phone stops it (Android stops after a few quiet seconds). */
  const [wakeTick, setWakeTick] = useState(0);
  const wakeFailures = useRef(0);
  const finalTextRef = useRef('');
  /** The recorded sentence (when the phone can save it), written down in any language by the server. */
  const audioUriRef = useRef<string | null>(null);
  /** The recogniser's confidence in its final words (speech in another language scores low). */
  const confidenceRef = useRef(0);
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

  const loadPlan = useCallback(async () => {
    try {
      const token = await getCustomerApiToken();
      const response = await fetch(`${API_URL}/me/pro`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) return;
      const body = (await response.json()) as Plan;
      if (!mounted.current) return;
      setPlan(body);
      setTier(body.plan === 'pro' ? 'pro' : 'standard');
    } catch { /* the plan is optional */ }
  }, []);
  // Also after coming back from the payment page.
  useEffect(() => navigation.addListener('focus', () => { void loadPlan(); }), [loadPlan, navigation]);
  useEffect(() => { void loadPlan(); }, [loadPlan]);
  const isPro = plan?.plan === 'pro';
  const messagesLeft = plan?.limits ? Math.max(0, plan.limits.messages - plan.used.messages) : null;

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
    } else if (action?.type === 'open_product' && isAssistantProduct(action.product)) {
      navigation.navigate('Tabs', { screen: 'Product', params: { product: action.product as Product } });
    } else if (action?.type === 'navigate' && typeof action.page === 'string') {
      // App screens where they exist; the rest open on the website.
      const tab = ({ market: 'Home', home: 'Home', highlights: 'Highlights', basket: 'Cart', orders: 'Tracking' } as Record<string, string>)[action.page];
      if (tab) navigation.navigate('Tabs', { screen: tab });
      else if (action.page === 'account') navigation.navigate('Account');
      else {
        const path = ({ help: '/faq', contact: '/m/contact', lists: '/m/list', how_it_works: '/how-it-works' } as Record<string, string>)[action.page];
        if (path) void Linking.openURL(`https://www.saplaya.org${path}`);
      }
    }
  }, [navigation, push, store]);

  const send = useCallback(async (raw: string, viaVoice = false, spokenLanguage?: string) => {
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
          language: spokenLanguage || assistantLanguage(),
          place: place.approximate ? undefined : place.label.slice(0, 160),
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || undefined,
          memory: false,
          tier: isPro ? tier : 'standard',
          voice: viaVoice,
          session_id: sessionId ?? undefined,
          basket: store.lines.map((line) => ({ product_id: line.product.id, qty: line.qty, name: labeledName(line.product), unit: line.product.unit })),
        }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        if (body?.code === 'daily_limit' || body?.code === 'pro_required') {
          push({ kind: 'upgrade', text: String(body.error) });
          // Spoken questions get a spoken answer, even when it is a limit.
          if (viaVoice) say(String(body.error));
          return;
        }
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
          if (viaVoice) say(String(data.error));
        } else if (event === 'done' && typeof data.session_id === 'string') {
          void AsyncStorage.setItem(SESSION_KEY, data.session_id);
        }
      });
      if (speechBuffer.trim()) say(speechBuffer.trim());
      setPlan((current) => (current && current.plan === 'standard' ? { ...current, used: { messages: current.used.messages + 1, voice: current.used.voice + (viaVoice ? 1 : 0) } } : current));
      // When Saplaya asks a question by voice, listen for the answer once it stops speaking.
      followUpRef.current = viaVoice && /[?？]\s*$/.test(replyText.trim());
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : 'Something went wrong.';
        push({ kind: 'error', text: message });
        if (viaVoice) say(message);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  }, [applyAction, busy, handsFree, isPro, place.approximate, place.label, push, say, speak, stopSpeaking, store.lines, tier]);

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
    confidenceRef.current = 0;
    audioUriRef.current = null;
    setListening(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    // Keep the recording too, so speech in any language can be written down exactly.
    ExpoSpeechRecognitionModule.start({ lang: listenLanguage(), interimResults: true, continuous: false, recordingOptions: { persist: true, outputSampleRate: 16000, outputEncoding: 'pcmFormatInt16' } });
  }, [ensureMic, listenLanguage, stopSpeaking]);

  const startWake = useCallback(async () => {
    if (!(await ensureMic())) { setHandsFree(false); return; }
    modeRef.current = 'wake';
    ExpoSpeechRecognitionModule.start({ lang: listenLanguage(), interimResults: true, continuous: true });
  }, [ensureMic, listenLanguage]);

  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results[0]?.transcript ?? '';
    if (modeRef.current === 'command') {
      if (event.isFinal) {
        finalTextRef.current = transcript;
        confidenceRef.current = typeof event.results[0]?.confidence === 'number' ? event.results[0].confidence : 0;
      }
      setInterim(transcript);
    } else if (modeRef.current === 'wake') {
      wakeFailures.current = 0;
      const match = WAKE_WORD.exec(transcript);
      if (!match) return;
      const request = transcript.slice(match.index + match[0].length).trim();
      if (request && !event.isFinal) return;
      modeRef.current = 'idle';
      try { ExpoSpeechRecognitionModule.abort(); } catch { /* idle */ }
      const confidence = event.results[0]?.confidence;
      // A whole request understood with confidence is answered at once; otherwise record it and write it down.
      if (request.length > 1 && (typeof confidence !== 'number' || confidence <= 0 || confidence >= 0.6)) void send(request, true, listenLanguage());
      else void startListening();
    }
  });

  useSpeechRecognitionEvent('audioend', (event) => {
    if (modeRef.current === 'command' && event.uri) audioUriRef.current = event.uri;
  });

  /** Sends the saved recording to be written down in whatever language was spoken. */
  const transcribe = useCallback(async (uri: string) => {
    const type = /\.wav$/i.test(uri) ? 'audio/wav' : /\.(m4a|mp4|aac)$/i.test(uri) ? 'audio/mp4' : null;
    if (!type) return null;
    const audio = await (await fetch(uri)).blob();
    const token = await getCustomerApiToken();
    const response = await fetch(`${API_URL}/assistant/transcribe`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': type }, body: audio });
    if (!response.ok) return null;
    const body = await response.json().catch(() => null);
    return typeof body?.text === 'string' ? { text: body.text.trim(), language: typeof body.language === 'string' ? body.language : undefined } : null;
  }, []);

  useSpeechRecognitionEvent('end', () => {
    const mode = modeRef.current;
    modeRef.current = 'idle';
    if (mode === 'wake') {
      // Keep listening for "Saplaya": start again, waiting longer after repeated failures.
      const delay = wakeFailures.current ? Math.min(30_000, 1000 * 2 ** wakeFailures.current) : 300;
      setTimeout(() => { if (mounted.current) setWakeTick((tick) => tick + 1); }, delay);
      return;
    }
    if (mode === 'command') {
      const heard = finalTextRef.current.trim();
      finalTextRef.current = '';
      // Fast path: the phone understood it with confidence in the language it listened in.
      if (heard && confidenceRef.current >= 0.8) {
        audioUriRef.current = null;
        setListening(false);
        setInterim('');
        void send(heard, true, listenLanguage());
        return;
      }
      void (async () => {
        // The file is ready shortly after the recogniser stops.
        for (let wait = 0; wait < 6 && !audioUriRef.current; wait += 1) await new Promise((resolve) => setTimeout(resolve, 100));
        const uri = audioUriRef.current;
        audioUriRef.current = null;
        let written: { text: string; language?: string } | null = null;
        if (uri) {
          setInterim(heard || 'Understanding…');
          written = await transcribe(uri).catch(() => null);
        }
        setListening(false);
        setInterim('');
        if (written?.text) void send(written.text, true, written.language);
        else if (heard) void send(heard, true);
      })();
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      setMicProblem('Allow the microphone in your phone settings to talk to Saplaya.');
      setHandsFree(false);
    }
    if (modeRef.current === 'command') setListening(false);
    if (modeRef.current === 'wake' && event.error !== 'no-speech' && event.error !== 'aborted') wakeFailures.current += 1;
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
  }, [busy, canListen, handsFree, listening, speaking, startWake, entries.length, wakeTick]);

  const toggleMic = () => {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    void startListening();
  };

  const buyPro = async () => {
    setPayError('');
    const digits = payPhone.replace(/[^\d+]/g, '');
    const phone = digits.startsWith('+') ? digits : digits.startsWith('0') ? `+255${digits.slice(1)}` : `+255${digits}`;
    if (!/^\+[1-9]\d{8,14}$/.test(phone)) { setPayError('Enter your mobile money number, for example 0712 345 678.'); return; }
    setPaying(true);
    try {
      const token = await getCustomerApiToken();
      const response = await fetch(`${API_URL}/me/pro/checkout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const body = await response.json().catch(() => null);
      if (body?.code === 'login_required') { navigation.navigate('Account'); return; }
      if (!response.ok || typeof body?.redirect_url !== 'string') throw new Error(body?.error ?? 'Could not open the payment page. Please try again.');
      await Linking.openURL(body.redirect_url);
      setUpgradeOpen(false);
    } catch (error) {
      setPayError(error instanceof Error ? error.message : 'Could not open the payment page. Please try again.');
    } finally {
      if (mounted.current) setPaying(false);
    }
  };

  const newChat = async () => {
    stopSpeaking();
    abortRef.current?.abort();
    await AsyncStorage.removeItem(SESSION_KEY).catch(() => {});
    setEntries([]);
    setUpgradeOpen(false);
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
          <View style={styles.row}>
            <Text style={styles.title}>{NAME}</Text>
            {isPro && <View style={styles.pro}><Text style={styles.proText}>PRO</Text></View>}
          </View>
          <Text numberOfLines={1} style={styles.subtitle}>{listening ? 'Listening…' : busy ? 'Thinking…' : speaking ? 'Speaking…' : handsFree ? 'Say “Saplaya” to start' : 'Ask in any language'}</Text>
        </View>
        <Pressable onPress={() => void newChat()} accessibilityRole="button" accessibilityLabel="New chat" style={styles.iconButton}>
          <Ionicons name="create-outline" size={22} color={colors.ink} />
        </Pressable>
        <Pressable onPress={() => { if (speak) stopSpeaking(); setSpeak((value) => !value); }} accessibilityRole="switch" accessibilityState={{ checked: speak }} accessibilityLabel="Speak replies" style={styles.iconButton}>
          <Ionicons name={speak ? 'volume-high' : 'volume-mute'} size={22} color={colors.green} />
        </Pressable>
        <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel={`Close ${NAME}`} style={styles.iconButton}>
          <Ionicons name="close" size={24} color={colors.ink} />
        </Pressable>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.messages}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
        >
          {available === false && <Text style={styles.error}>{NAME} is not available right now. Please try again later.</Text>}
          {upgradeOpen && (
            <View style={styles.upgrade}>
              <View style={styles.row}><Ionicons name="diamond" size={18} color={colors.yellowDeep} /><Text style={styles.cardTitle}>Saplaya Pro</Text></View>
              {PRO_FEATURES.map((feature) => <View key={feature} style={styles.row}><Ionicons name="checkmark" size={16} color={colors.green} /><Text style={styles.cardLineText}>{feature}</Text></View>)}
              {plan && <Text style={styles.cardMuted}><Text style={styles.cardTotal}>{formatPrice(plan.price_tzs)}</Text> for {plan.days} days. It does not renew by itself.</Text>}
              {plan?.can_buy === false || !tiers.some((option) => option.id === 'pro' && option.available) ? (
                <Text style={styles.cardMuted}>Log in from your account to get Pro.</Text>
              ) : (
                <>
                  <TextInput value={payPhone} onChangeText={setPayPhone} keyboardType="phone-pad" placeholder="Mobile money number" placeholderTextColor={colors.muted} style={styles.payInput} accessibilityLabel="Mobile money number" />
                  {!!payError && <Text style={styles.error}>{payError}</Text>}
                  <Pressable onPress={() => void buyPro()} disabled={paying} accessibilityRole="button" style={[styles.cardButton, { justifyContent: 'center' }, paying && { opacity: 0.6 }]}>
                    <Text style={styles.cardButtonText}>{paying ? 'Opening payment…' : 'Pay with mobile money or card'}</Text>
                  </Pressable>
                </>
              )}
            </View>
          )}
          {entries.length === 0 && available !== false && !upgradeOpen && (
            <View style={styles.empty}>
              <IntelligenceMark size={64} />
              <Text style={styles.emptyTitle}>What can I help with?</Text>
              {SUGGESTIONS.map((suggestion) => (
                <Pressable key={suggestion} onPress={() => void send(suggestion)} style={styles.suggestion} accessibilityRole="button">
                  <Text style={styles.suggestionText}>{suggestion}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {entries.map((entry) => {
            if (entry.kind === 'user') return <View key={entry.id} style={[styles.bubble, styles.userBubble]}><Text style={styles.userText}>{entry.text}</Text></View>;
            if (entry.kind === 'assistant') return <View key={entry.id} style={styles.botRow}><IntelligenceMark size={24} /><Text style={[styles.botText, { flex: 1 }]}>{entry.text}</Text></View>;
            if (entry.kind === 'upgrade') {
              return (
                <View key={entry.id} style={styles.card}>
                  <Text style={styles.cardLineText}>{entry.text}</Text>
                  <Pressable onPress={() => setUpgradeOpen(true)} accessibilityRole="button" style={[styles.cardButton, { alignSelf: 'flex-start' }]}><Ionicons name="diamond" size={15} color={colors.white} /><Text style={styles.cardButtonText}>Get Pro</Text></Pressable>
                </View>
              );
            }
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

        {menuOpen && (
          <View style={styles.menu}>
            <Pressable onPress={() => { setTier('standard'); setMenuOpen(false); }} accessibilityRole="menuitem" style={styles.menuItem}>
              <Ionicons name="chatbubble-ellipses" size={18} color={colors.green} />
              <View style={{ flex: 1 }}>
                <Text style={styles.menuTitle}>{NAME}</Text>
                <Text style={styles.cardMuted}>{messagesLeft === null ? 'Everyday help' : `Everyday help · ${messagesLeft} messages left today`}</Text>
              </View>
              {(!isPro || tier !== 'pro') && <Ionicons name="checkmark" size={18} color={colors.green} />}
            </Pressable>
            <Pressable onPress={() => { setMenuOpen(false); if (isPro) setTier('pro'); else setUpgradeOpen(true); }} accessibilityRole="menuitem" style={styles.menuItem}>
              <Ionicons name="diamond" size={18} color={colors.yellowDeep} />
              <View style={{ flex: 1 }}>
                <Text style={styles.menuTitle}>{NAME} Pro</Text>
                <Text style={styles.cardMuted}>Unlimited chats and voice, smarter answers</Text>
              </View>
              {isPro ? (tier === 'pro' && <Ionicons name="checkmark" size={18} color={colors.green} />) : <Text style={styles.upgradeChip}>Upgrade</Text>}
            </Pressable>
            {entries.length > 0 && (
              <Pressable onPress={() => { setMenuOpen(false); void forget(); }} accessibilityRole="menuitem" style={styles.menuItem}>
                <Ionicons name="trash-outline" size={18} color="#B71C1C" />
                <Text style={[styles.menuTitle, { color: '#B71C1C' }]}>Delete my chats</Text>
              </Pressable>
            )}
          </View>
        )}
        <View style={styles.composer}>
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
          <View style={styles.composerRow}>
            <Pressable onPress={() => setMenuOpen((value) => !value)} accessibilityRole="button" accessibilityLabel={isPro ? 'Choose a model' : 'Choose a model or upgrade'} style={styles.modelButton}>
              <Ionicons name={isPro && tier === 'pro' ? 'diamond' : 'chatbubble-ellipses'} size={17} color={isPro && tier === 'pro' ? colors.yellowDeep : colors.muted} />
              {isPro && tier === 'pro' && <Text style={styles.menuTitle}>Pro</Text>}
              <Ionicons name="chevron-down" size={14} color={colors.muted} />
            </Pressable>
            {canListen && (
              <Pressable onPress={() => setHandsFree((value) => !value)} accessibilityRole="switch" accessibilityState={{ checked: handsFree }} accessibilityLabel="Hands-free: listen for Saplaya" style={[styles.roundButton, handsFree && { backgroundColor: colors.yellow }]}>
                <Ionicons name={handsFree ? 'ear' : 'ear-outline'} size={19} color={colors.ink} />
              </Pressable>
            )}
            {messagesLeft !== null && messagesLeft <= 5 && <Text style={styles.cardMuted}>{messagesLeft} left today</Text>}
            <View style={{ flex: 1 }} />
            {canListen && (
              <Pressable onPress={toggleMic} accessibilityRole="button" accessibilityLabel={listening ? 'Stop listening' : 'Talk to Saplaya'} style={[styles.roundButton, listening && { backgroundColor: '#C62828' }]}>
                <Ionicons name={listening ? 'stop' : 'mic'} size={20} color={listening ? colors.white : colors.ink} />
              </Pressable>
            )}
            <Pressable onPress={() => void send(draft)} disabled={!draft.trim() || busy} accessibilityRole="button" accessibilityLabel="Send" style={[styles.send, (!draft.trim() || busy) && { backgroundColor: colors.line }]}>
              <Ionicons name="arrow-up" size={20} color={!draft.trim() || busy ? colors.muted : colors.white} />
            </Pressable>
          </View>
        </View>
        <Text style={styles.privacy}>{NAME} can make mistakes. Check prices and amounts before you pay.</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: colors.yellow, backgroundColor: colors.white },
  title: { fontSize: 19, fontWeight: '900', color: colors.ink },
  subtitle: { fontSize: 12, fontWeight: '700', color: colors.muted },
  pro: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: '#1B5E20' },
  proText: { color: colors.yellow, fontWeight: '900', fontSize: 10, letterSpacing: 1.8 },
  botRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', alignSelf: 'stretch' },
  upgrade: { gap: 8, padding: 16, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.yellow, backgroundColor: '#FFF8E1' },
  upgradeChip: { overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.yellow, color: colors.ink, fontWeight: '900', fontSize: 11 },
  payInput: { minHeight: 48, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white, fontSize: 16, color: colors.ink },
  menu: { marginHorizontal: 12, marginBottom: 6, padding: 6, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12 },
  menuTitle: { fontWeight: '900', color: colors.ink, fontSize: 14 },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  modelButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, paddingHorizontal: 10, borderRadius: 20 },
  roundButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  note: { textAlign: 'center', paddingVertical: 6, backgroundColor: '#FFF8D6', color: colors.ink, fontWeight: '700', fontSize: 13 },
  messages: { padding: 14, gap: 10, flexGrow: 1 },
  empty: { alignItems: 'center', gap: 10, paddingTop: 30 },
  emptyTitle: { fontSize: 20, fontWeight: '900', color: colors.ink, marginBottom: 6 },
  suggestion: { alignSelf: 'stretch', paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.yellow, backgroundColor: colors.white },
  suggestionText: { fontWeight: '700', color: colors.ink },
  bubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  userBubble: { alignSelf: 'flex-end', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  botBubble: { alignSelf: 'flex-start', backgroundColor: '#FFF8D6', borderBottomLeftRadius: 6 },
  userText: { color: colors.ink, fontSize: 15, lineHeight: 21 },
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
  composer: { marginHorizontal: 12, marginTop: 6, padding: 8, gap: 4, borderRadius: 26, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  input: { minHeight: 40, maxHeight: 120, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4, fontSize: 15, color: colors.ink },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  privacy: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4, fontSize: 11, color: colors.muted, textAlign: 'center' },
});
