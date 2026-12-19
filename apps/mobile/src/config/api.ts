import Constants from 'expo-constants';

const configuredApiUrl = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api').replace(/\/+$/, '');

function localExpoApiUrl() {
  if (!__DEV__) return null;
  const host = Constants.expoConfig?.hostUri ?? Constants.expoGoConfig?.debuggerHost;
  if (!host) return null;
  try {
    const hostname = new URL(host.includes('://') ? host : `http://${host}`).hostname;
    return `http://${hostname}:3000/api`;
  } catch {
    return null;
  }
}

export const API_URL = localExpoApiUrl() ?? configuredApiUrl;
