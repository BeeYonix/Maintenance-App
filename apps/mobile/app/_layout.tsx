import { Stack } from 'expo-router';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { AppState } from 'react-native';

Notifications.setNotificationHandler({ handleNotification: async (notification) => {
  const handledByTechnicianScreen = AppState.currentState === 'active' && notification.request.content.data?.alertKind === 'technician-offer';
  return { shouldShowAlert: !handledByTechnicianScreen, shouldShowBanner: !handledByTechnicianScreen, shouldShowList: true, shouldPlaySound: !handledByTechnicianScreen, shouldSetBadge: true };
} });
void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  useEffect(() => {
    let handled = '';
    const openTicket = (response: Notifications.NotificationResponse) => {
      const ticketId = response.notification.request.content.data?.ticketId;
      if (typeof ticketId === 'string' && ticketId !== handled) { handled = ticketId; router.push(`/?ticketId=${encodeURIComponent(ticketId)}`); void Notifications.clearLastNotificationResponseAsync(); }
    };
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      openTicket(response);
    });
    const last = Notifications.getLastNotificationResponse();
    if (last) openTicket(last);
    return () => subscription.remove();
  }, []);
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#111827' }, animation: 'none' }} />;
}
