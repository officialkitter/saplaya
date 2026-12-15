import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { API_URL } from '../lib/supabase';
import IntelligenceMark from './IntelligenceMark';

let cachedAvailable: boolean | null = null;

/** Round Saplaya button above the tab bar; hidden when the assistant is switched off. */
export default function AssistantLauncher({ onPress, bottom = 88 }: { onPress: () => void; bottom?: number }) {
  const [available, setAvailable] = useState(cachedAvailable === true);
  useEffect(() => {
    if (cachedAvailable !== null) return;
    let live = true;
    fetch(`${API_URL}/assistant/status`).then((response) => response.json()).then((body) => {
      cachedAvailable = body?.available === true;
      if (live) setAvailable(cachedAvailable);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!available) return null;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Open Saplaya assistant" style={[styles.button, { bottom }]} hitSlop={6}>
      <IntelligenceMark size={56} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute', right: 16, width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFFFFF', shadowColor: '#1B4D22', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 10,
  },
});
