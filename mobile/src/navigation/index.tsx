import React, { useState } from 'react';
import { View } from 'react-native';
import { createNavigationContainerRef, NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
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
import FloatingTabBar from '../components/FloatingTabBar';
import OfflinePill from '../components/OfflinePill';
import TopBasket from '../components/TopBasket';
import { volumeTheme } from '../theme';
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
        <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ animation: 'fade' }} />
        <Stack.Screen name="Tabs" component={Tabs as never} options={{ animation: 'fade' }} />
        <Stack.Screen name="Account" component={AccountScreen} />
        <Stack.Screen name="AccountDetail" component={AccountDetailScreen} />
        <Stack.Screen name="Authentication" component={AuthenticationScreen} options={{ animation: 'fade_from_bottom' }} />
        <Stack.Screen name="LocationPicker" component={LocationPickerScreen} />
        <Stack.Screen name="Checkout" component={CheckoutScreen} />
        <Stack.Screen name="Assistant" component={AssistantScreen} options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

function Tabs({ navigation }: { navigation: { navigate: (name: string, params?: object) => void } }) {
  const [route, setRoute] = useState('Home');
  return (
    <View style={{ flex: 1 }}>
      <Tab.Navigator
        initialRouteName="Home"
        tabBar={(props) => <FloatingTabBar {...props} />}
        screenListeners={({ route: screen }) => ({ focus: () => setRoute(screen.name) })}
        screenOptions={{ headerShown: false, animation: 'shift' }}
      >
        <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Market' }} />
        <Tab.Screen name="Highlights" component={HighlightsScreen} />
        <Tab.Screen name="Tracking" component={TrackingScreen} options={{ title: 'Track order' }} />
        <Tab.Screen name="Cart" component={CartScreen} options={{ animation: 'fade' }} />
        <Tab.Screen name="Product" component={ProductDetailScreen} options={{ animation: 'fade' }} />
      </Tab.Navigator>
      <TopBasket visible={route !== 'Cart'} onOpen={() => navigation.navigate('Tabs', { screen: 'Cart' })} />
      <OfflinePill />
    </View>
  );
}
