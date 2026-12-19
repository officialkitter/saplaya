import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { View as MotiView } from 'moti/build/components/view';
import { useOccasion, type OccasionTheme } from '../lib/occasions';
import { colors } from '../theme';

const LOOK: Record<OccasionTheme, { bar: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }> = {
  christmas: { bar: '#1B5E20', icon: 'pine-tree' },
  new_year: { bar: '#13201A', icon: 'party-popper' },
  national: { bar: '#1B5E20', icon: 'star' },
  eid: { bar: '#14532D', icon: 'moon-waxing-crescent' },
  celebration: { bar: '#2E7D32', icon: 'party-popper' },
};

/** The same warm holiday greeting the website shows, at the top of Home. Closes for this session. */
export default function HolidayGreeting() {
  const occasion = useOccasion();
  const [closed, setClosed] = useState<string | null>(null);
  if (!occasion || closed === occasion.id) return null;
  const look = LOOK[occasion.theme];
  return (
    <MotiView
      from={{ opacity: 0, translateY: -6 }}
      animate={{ opacity: 1, translateY: 0 }}
      transition={{ type: 'timing', duration: 500 }}
      style={[styles.card, { backgroundColor: look.bar }]}
      accessibilityRole="text"
      accessibilityLabel={`${occasion.title}. ${occasion.message}`}
    >
      <View style={styles.badge}><MaterialCommunityIcons name={look.icon} size={20} color={colors.yellow} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title}>{occasion.title}</Text>
        {occasion.message ? <Text style={styles.message}>{occasion.message}</Text> : null}
      </View>
      <Pressable onPress={() => setClosed(occasion.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close greeting" style={styles.close}>
        <Ionicons name="close" size={18} color="rgba(255,255,255,0.8)" />
      </Pressable>
    </MotiView>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginHorizontal: 16, marginTop: 10, marginBottom: 4, paddingVertical: 12, paddingLeft: 12, paddingRight: 8, borderRadius: 18 },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  title: { color: colors.white, fontSize: 16, fontWeight: '800' },
  message: { color: 'rgba(255,255,255,0.88)', fontSize: 14, lineHeight: 19, marginTop: 2 },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});
