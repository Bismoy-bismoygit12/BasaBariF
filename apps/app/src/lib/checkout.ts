import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { absoluteUrl } from './api';

export const NATIVE_RETURN_URL = 'bashabari://payment-return';

/** Where the payment page should send the person back to when they finish. */
export function checkoutReturnUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}/payment-return`;
  }
  return NATIVE_RETURN_URL;
}

/**
 * Opens the gateway checkout. Native: an in-app browser that closes when the gateway redirects to
 * bashabari://payment-return, then resolves so the caller can re-check the attempt status.
 * Web: navigates the tab to the gateway; the /payment-return screen picks up afterwards.
 */
export async function openCheckout(checkoutUrl: string): Promise<'returned' | 'navigated'> {
  const url = await absoluteUrl(checkoutUrl);
  if (Platform.OS === 'web') {
    window.location.assign(url);
    return 'navigated';
  }
  await WebBrowser.openAuthSessionAsync(url, NATIVE_RETURN_URL);
  return 'returned';
}
