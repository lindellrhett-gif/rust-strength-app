import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Whose steps the phone is counting, and since when (src/domain/dailySteps.ts).
 * The iPhone keeps a week of steps for whoever carried it, so when a different
 * account signs in on this phone, its shared steps start from that moment:
 * the last person's walking never becomes the new account's (audit Medium 8,
 * Rhett's answer: only steps while signed in count).
 *
 * One record per phone, not per account: going back to an account after
 * someone else used the phone starts it again from then, since the other
 * person may have carried it in between.
 */
const KEY = 'steps-owner:v1';

interface Owner {
  userId: string;
  since: number;
}

/**
 * When this account's steps start counting, in epoch milliseconds. The first
 * call for an account (or the first on this build) starts it now.
 */
export async function stepsCountFrom(userId: string, now: number = Date.now()): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const owner = raw ? (JSON.parse(raw) as Partial<Owner>) : null;
    if (owner && owner.userId === userId && typeof owner.since === 'number') return owner.since;
  } catch {
    // Unreadable: start again from now, the safe side.
  }
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ userId, since: now } satisfies Owner));
  } catch {
    // Not saved: the next call starts from its own now, later still.
  }
  return now;
}
