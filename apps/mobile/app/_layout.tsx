import { Stack } from 'expo-router';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }) });

export default function RootLayout() {
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const ticketId = response.notification.request.content.data?.ticketId;
      if (typeof ticketId === 'string') router.push(`/?ticketId=${encodeURIComponent(ticketId)}`);
    });
    return () => subscription.remove();
  }, []);
  return <Stack screenOptions={{ headerShown: false }} />;
}
