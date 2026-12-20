import * as Haptics from 'expo-haptics';
import { pref } from './prefs';

/** expo-haptics, silenced when the shopper turns vibration off. */
export { ImpactFeedbackStyle, NotificationFeedbackType } from 'expo-haptics';
const quiet = () => Promise.resolve();
export const impactAsync = (style?: Haptics.ImpactFeedbackStyle) => (pref('haptics') ? Haptics.impactAsync(style) : quiet());
export const notificationAsync = (type?: Haptics.NotificationFeedbackType) => (pref('haptics') ? Haptics.notificationAsync(type) : quiet());
export const selectionAsync = () => (pref('haptics') ? Haptics.selectionAsync() : quiet());
