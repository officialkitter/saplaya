import React from 'react';
import { createNavigationContainerRef, NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import HomeScreen from '../screens/HomeScreen';
import ProductDetailScreen from '../screens/ProductDetailScreen';
import CartScreen from '../screens/CartScreen';
import TrackingScreen from '../screens/TrackingScreen';
import AccountScreen from '../screens/AccountScreen';
import AccountDetailScreen from '../screens/AccountDetailScreen';
import AuthenticationScreen from '../screens/AuthenticationScreen';
import LocationPickerScreen from '../screens/LocationPickerScreen';
import CheckoutScreen from '../screens/CheckoutScreen';
import OnboardingScreen from '../screens/OnboardingScreen';
import AssistantScreen from '../screens/AssistantScreen';
import HighlightsScreen from '../screens/HighlightsScreen';
import CartTabIcon from '../components/CartTabIcon';
import { colors, glassElevated, TAB_BAR, volumeTheme } from '../theme';
import { useStore } from '../store/StoreContext';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

export type RootStackParamList = {
  Onboarding: undefined;
  Tabs: undefined;
  Account: undefined;
  AccountDetail: { section: string };
  Authentication: undefined;
  LocationPicker: undefined;
  Checkout: undefined;
  Assistant: undefined;
};

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/**
 * Product detail lives INSIDE the tab navigator as a hidden tab so the tab bar
 * (and therefore the cart icon the particle flies to) stays visible.
 */
export default function Navigation({
  initialRouteName = 'Tabs',
  onReady,
}: {
  initialRouteName?: 'Tabs' | 'Onboarding';
  onReady?: () => void;
}) {
  const { mode } = useStore();
  const tierTheme = volumeTheme(mode);
  const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: tierTheme.background, primary: tierTheme.accent } };
  return (
    <NavigationContainer ref={navigationRef} theme={theme} onReady={onReady}>
      <Stack.Navigator id="RootStack" initialRouteName={initialRouteName} screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: tierTheme.background } }}>
        <Stack.Screen name="Onboarding" component={OnboardingScreen} />
        <Stack.Screen name="Tabs" component={Tabs} />
        <Stack.Screen name="Account" component={AccountScreen} />
        <Stack.Screen name="AccountDetail" component={AccountDetailScreen} />
        <Stack.Screen name="Authentication" component={AuthenticationScreen} />
        <Stack.Screen name="LocationPicker" component={LocationPickerScreen} />
        <Stack.Screen name="Checkout" component={CheckoutScreen} />
        <Stack.Screen name="Assistant" component={AssistantScreen} options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

function Tabs() {
  const { mode } = useStore();
  const tierTheme = volumeTheme(mode);
  return (
    <Tab.Navigator
      initialRouteName="Home"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: tierTheme.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontWeight: '700', fontSize: 12 },
        tabBarStyle: {
          ...glassElevated,
          position: 'absolute',
          left: 10,
          right: 10,
          bottom: TAB_BAR.bottom,
          height: TAB_BAR.height,
          paddingTop: 6,
          borderRadius: 24,
          borderTopWidth: 1,
          borderTopColor: 'rgba(255,255,255,0.92)',
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderBottomWidth: 1,
        },
      }}
    >
      <Tab.Screen
        name="Highlights"
        component={HighlightsScreen}
        options={{ tabBarIcon: ({ color, size, focused }) => <Ionicons name="sparkles" size={size} color={focused ? tierTheme.icon : color} />, tabBarLabel: 'Highlights' }}
      />
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ tabBarIcon: ({ color, size, focused }) => <Ionicons name="storefront" size={size} color={focused ? tierTheme.icon : color} />, tabBarLabel: 'Shop' }}
      />
      <Tab.Screen
        name="Cart"
        component={CartScreen}
        options={{ tabBarIcon: ({ color, size, focused }) => <CartTabIcon color={focused ? tierTheme.icon : color} size={size} />, tabBarLabel: 'Basket' }}
      />
      <Tab.Screen
        name="Tracking"
        component={TrackingScreen}
        options={{ tabBarIcon: ({ color, size, focused }) => <Ionicons name="navigate-circle" size={size} color={focused ? tierTheme.icon : color} />, tabBarLabel: 'Track' }}
      />
      <Tab.Screen
        name="Product"
        component={ProductDetailScreen}
        options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }}
      />
    </Tab.Navigator>
  );
}
