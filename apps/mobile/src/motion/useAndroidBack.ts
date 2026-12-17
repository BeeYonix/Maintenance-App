import React from 'react';
import { BackHandler, Platform } from 'react-native';

export function useAndroidBack(active: boolean, onBack: () => void) {
  const callback = React.useRef(onBack);
  callback.current = onBack;
  React.useEffect(() => {
    if (Platform.OS !== 'android' || !active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { callback.current(); return true; });
    return () => subscription.remove();
  }, [active]);
}
