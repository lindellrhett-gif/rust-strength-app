import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The documents version each account last agreed to on this phone, so its
 * owner can open the app with no signal (src/domain/consentGate.ts). Saved
 * only after the server shows the agreement, or the consent screen saved it.
 * Kept per account: one person's agreement never opens the app for another.
 */
const key = (userId: string) => `consent-accepted:${userId}`;

export async function rememberedConsent(userId: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key(userId));
  } catch {
    return null;
  }
}

export async function rememberConsent(userId: string, version: string): Promise<void> {
  try {
    await AsyncStorage.setItem(key(userId), version);
  } catch {
    // Only offline use depends on it; the server still has the agreement.
  }
}
