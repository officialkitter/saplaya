import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { View as MotiView } from 'moti/build/components/view';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import { useOccasion, type OccasionTheme } from '../lib/occasions';
import { colors } from '../theme';

const LOOK: Record<OccasionTheme, { bar: string; icon: IconName }> = {
  christmas: { bar: '#1B5E20', icon: 'pine-tree' },
  new_year: { bar: '#13201A', icon: 'party-popper' },
  national: { bar: '#1B5E20', icon: 'star' },
  eid: { bar: '#14532D', icon: 'moon-waxing-crescent' },
  celebration: { bar: '#2E7D32', icon: 'party-popper' },
};

/** A bauble hanging from the top edge of the Christmas banner. */
function Bauble({ left, drop, color, size }: { left: string; drop: number; color: string; size: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: left as `${number}%`, alignItems: 'center' }}>
      <View style={{ width: 1, height: drop, backgroundColor: 'rgba(255,213,79,0.7)' }} />
      <Svg width={size} height={size + 6} viewBox="0 0 24 30">
        <Rect x={9} y={0} width={6} height={5} rx={1} fill="#E0B43A" />
        <Circle cx={12} cy={17} r={11} fill={color} />
        <Path d="M3 15.5c5 2.6 13 2.6 18 0" stroke="#FFD54F" strokeWidth={1.6} fill="none" />
        <Ellipse cx={8} cy={12} rx={2.6} ry={3.6} fill="#FFFFFF" opacity={0.35} />
      </Svg>
    </View>
  );
}

function Holly() {
  return (
    <Svg width={42} height={28} viewBox="0 0 48 32">
      <Path d="M22 18C17 10 8 9 2 12c4 1 5 4 4 7 3-2 6-1 8 2 1-3 4-4 8-3z" fill="#2E7D32" />
      <Path d="M26 18c5-8 14-9 20-6-4 1-5 4-4 7-3-2-6-1-8 2-1-3-4-4-8-3z" fill="#1B5E20" />
      <Circle cx={21} cy={20} r={3.6} fill="#C62828" />
      <Circle cx={27} cy={20} r={3.6} fill="#B71C1C" />
      <Circle cx={24} cy={15.5} r={3.6} fill="#D32F2F" />
    </Svg>
  );
}

/** The Christmas banner: evergreen into berry red, hanging baubles and a greeting card note. */
function ChristmasBanner({ message, onClose, boxing }: { message: string; onClose: () => void; boxing: boolean }) {
  const lead = boxing ? 'Happy' : 'Wishing you a';
  const day = boxing ? 'Boxing Day' : 'Merry Christmas';
  return (
    <MotiView from={{ opacity: 0, translateY: -8 }} animate={{ opacity: 1, translateY: 0 }} transition={{ type: 'timing', duration: 600 }} style={styles.xmasWrap}>
      <LinearGradient colors={['#0E3B14', '#1B5E20', '#6E1616']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.xmas}>
        <Bauble left="62%" drop={18} color="#C62828" size={24} />
        <Bauble left="72%" drop={40} color="#FFD54F" size={20} />
        <Bauble left="82%" drop={10} color="#2E7D32" size={22} />
        <View accessible accessibilityRole="text" accessibilityLabel={`${lead} ${day}. ${message}`}>
          <Text style={styles.xmasEyebrow}>{boxing ? 'BOXING DAY, 26 DECEMBER' : 'SEASON’S GREETINGS FROM SAPLAYA'}</Text>
          <Text style={styles.xmasTitle}>{lead}{'\n'}<Text style={{ color: colors.yellow }}>{day}</Text></Text>
          {message ? <Text style={styles.xmasMessage}>{message}</Text> : null}
        </View>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close greeting" style={styles.xmasClose}>
          <Icon name="close" size={18} color="rgba(255,255,255,0.85)" />
        </Pressable>
      </LinearGradient>
      <View style={styles.note}>
        <Holly />
        <View style={{ flex: 1 }}>
          <Text style={styles.noteTitle}>{boxing ? 'Happy Boxing Day and a happy new year ahead' : 'Merry Christmas and a happy new year'}</Text>
          <Text style={styles.noteBody}>Thank you for letting us bring fresh food to your home this year. With love, the Saplaya family.</Text>
        </View>
      </View>
    </MotiView>
  );
}

/** The same warm holiday greeting the website shows, at the top of Home. Closes for this session. */
export default function HolidayGreeting() {
  const occasion = useOccasion();
  const [closed, setClosed] = useState<string | null>(null);
  if (!occasion || closed === occasion.id) return null;
  if (occasion.theme === 'christmas') return <ChristmasBanner message={occasion.message} boxing={occasion.id.startsWith('boxing-day')} onClose={() => setClosed(occasion.id)} />;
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
      <View style={styles.badge}><Icon name={look.icon} size={20} color={colors.yellow} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.title}>{occasion.title}</Text>
        {occasion.message ? <Text style={styles.message}>{occasion.message}</Text> : null}
      </View>
      <Pressable onPress={() => setClosed(occasion.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close greeting" style={styles.close}>
        <Icon name="close" size={18} color="rgba(255,255,255,0.8)" />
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
  xmasWrap: { marginHorizontal: 16, marginTop: 10, marginBottom: 6 },
  xmas: { borderRadius: 22, paddingTop: 54, paddingBottom: 18, paddingHorizontal: 18, overflow: 'hidden' },
  xmasEyebrow: { color: '#FFE08A', fontSize: 10.5, fontWeight: '800', letterSpacing: 1.6 },
  xmasTitle: { color: colors.white, fontSize: 30, lineHeight: 34, fontWeight: '800', marginTop: 6, fontFamily: 'serif' },
  xmasMessage: { color: 'rgba(255,255,255,0.9)', fontSize: 14.5, lineHeight: 20, marginTop: 8 },
  xmasClose: { position: 'absolute', top: 10, right: 10, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8, padding: 12, borderRadius: 16, backgroundColor: '#FFFBF2', borderWidth: 1, borderColor: '#E2C77A' },
  noteTitle: { color: '#8E1B1B', fontSize: 15, fontWeight: '800', fontFamily: 'serif' },
  noteBody: { color: '#4A3A28', fontSize: 13, lineHeight: 18, marginTop: 2 },
});
