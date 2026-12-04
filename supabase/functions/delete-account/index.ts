/**
 * Deletes the signed-in person's account, in this order:
 *
 *  1. Sign in with Apple, if the account uses it. Apple requires an app to
 *     revoke its tokens when such an account is deleted. The app sends a
 *     fresh one-time code from Apple (appleAuthorizationCode, with the
 *     appleClientId it was issued to); this trades it for the app's tokens
 *     and revokes them straight away, so no Apple token is ever stored.
 *     If this fails, nothing is deleted.
 *  2. Everything here, through rpc_delete_my_account, called as them so it
 *     runs exactly as it does from the app. If this fails, nothing else is
 *     deleted, so the account and its purchase records stay together.
 *  3. Their workout photos (0054), the files in their folder of the
 *     workout-photos bucket. The rows went in step 2, but files can only be
 *     deleted through Storage. Files kept for staff are left: a photo with
 *     a report still open, or one held after its check for a child-safety
 *     review (photo_evidence). If this fails, the account stays deleted,
 *     nobody can see the files (no row points at them), the account id is
 *     logged, and the scheduled photo-cleanup function deletes them within
 *     a day or so. It also catches accounts deleted by an older app, which
 *     called rpc_delete_my_account itself.
 *  4. Their RevenueCat customer, once subscriptions are on, so its purchase
 *     records don't outlive the account. This runs only after the account is
 *     gone. If RevenueCat fails then, the account stays deleted and the
 *     leftover customer is logged by id for removal by hand.
 *
 * Deleting the account doesn't cancel an Apple subscription; only the person
 * can, in their Apple ID settings. The app says so before they delete.
 *
 * Secrets: REVENUECAT_SECRET_API_KEY (once subscriptions are on), and for
 * Sign in with Apple APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY (the
 * Sign in with Apple key's .p8 file, pasted whole). SUPABASE_URL,
 * SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Deploy normally (JWT
 * verification on):
 *   supabase functions deploy delete-account
 */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { importPKCS8, SignJWT } from 'npm:jose@5.9.6';

import {
  APPLE_REVOKE_URL,
  APPLE_TOKEN_URL,
  appleAccountId,
  clientSecretClaims,
  idTokenSubject,
  isAppleClientId,
  revokeRequestBody,
  tokenRequestBody,
} from '../_shared/apple.ts';

const REVENUECAT_SECRET = Deno.env.get('REVENUECAT_SECRET_API_KEY');
const APPLE_TEAM_ID = Deno.env.get('APPLE_TEAM_ID');
const APPLE_KEY_ID = Deno.env.get('APPLE_KEY_ID');
// A key pasted with its line breaks written as \n still reads as the key.
const APPLE_PRIVATE_KEY = Deno.env.get('APPLE_PRIVATE_KEY')?.replace(/\\n/g, '\n');

const PHOTO_BUCKET = 'workout-photos';

/**
 * Deletes the files in the person's photo folder, except those kept for
 * staff. Their own folder holds nothing but their workout photos, named
 * <id>/<workout>_<random>.jpg.
 * Returns false if any of it failed.
 */
async function removePhotos(userId: string): Promise<boolean> {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return false;
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Photos kept for staff (photo_evidence, 0054): a refusal held for a
  // child-safety review, or a photo with a report still open. Step 2 copied
  // them there as the checks and reports went. If that can't be read,
  // nothing is deleted, and photo-cleanup deletes the rest later.
  const { data: keep, error: keepError } = await admin
    .from('photo_evidence')
    .select('object_path')
    .like('object_path', `${userId}/%`)
    .is('released_at', null);
  if (keepError) return false;
  const kept = new Set((keep ?? []).map((r: { object_path: string }) => r.object_path));
  const bucket = admin.storage.from(PHOTO_BUCKET);
  // Removing shifts the listing, so each read starts after the kept files
  // seen so far, which are all that's left before it. One more read than
  // removals, so a folder emptied by the last allowed removal still counts
  // as done.
  let skipped = 0;
  for (let round = 0; round <= 100; round += 1) {
    const { data, error } = await bucket.list(userId, {
      limit: 100,
      offset: skipped,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) return false;
    const names = (data ?? []).filter((f) => f.id).map((f) => `${userId}/${f.name}`);
    if (names.length === 0) return true;
    if (round === 100) return false;
    const doomed = names.filter((n) => !kept.has(n));
    skipped += names.length - doomed.length;
    if (doomed.length === 0) continue;
    const removed = await bucket.remove(doomed);
    if (removed.error || (removed.data?.length ?? 0) === 0) return false;
  }
  return false;
}

const reply = (status: number, message: string) =>
  new Response(JSON.stringify({ message }), { status, headers: { 'Content-Type': 'application/json' } });

const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
const APPLE_FAILED = 'Couldn’t disconnect Sign in with Apple. Nothing was deleted; please try again.';

/** A client secret for Apple's token endpoints, made fresh for this request. */
async function appleClientSecret(clientId: string): Promise<string> {
  const key = await importPKCS8(APPLE_PRIVATE_KEY!, 'ES256');
  return new SignJWT(clientSecretClaims(APPLE_TEAM_ID!, clientId, Math.floor(Date.now() / 1000)))
    .setProtectedHeader({ alg: 'ES256', kid: APPLE_KEY_ID! })
    .sign(key);
}

/** Revokes the app's Apple tokens for this account. Returns what went wrong, or null when done. */
async function revokeApple(accountId: string, code: unknown, clientId: unknown): Promise<string | null> {
  if (typeof code !== 'string' || !code || !isAppleClientId(clientId)) {
    return 'Confirm with Apple to delete this account. Nothing was deleted.';
  }
  if (!APPLE_TEAM_ID || !APPLE_KEY_ID || !APPLE_PRIVATE_KEY) {
    return 'Couldn’t disconnect Sign in with Apple. Nothing was deleted; please email us.';
  }
  const secret = await appleClientSecret(clientId);

  const tokenRes = await fetch(APPLE_TOKEN_URL, {
    method: 'POST',
    headers: FORM,
    body: tokenRequestBody(clientId, secret, code),
  });
  if (!tokenRes.ok) return 'Apple didn’t accept the confirmation. Nothing was deleted; please try again.';
  const tokens = (await tokenRes.json()) as { refresh_token?: string; id_token?: string };
  // The code must come from the Apple ID on this account, not another one.
  if (idTokenSubject(tokens.id_token) !== accountId) {
    return 'That Apple ID isn’t the one on this account. Nothing was deleted.';
  }
  if (!tokens.refresh_token) return APPLE_FAILED;

  const revokeRes = await fetch(APPLE_REVOKE_URL, {
    method: 'POST',
    headers: FORM,
    body: revokeRequestBody(clientId, secret, tokens.refresh_token),
  });
  return revokeRes.ok ? null : APPLE_FAILED;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, 'Method not allowed');
  const authorization = req.headers.get('Authorization');
  if (!authorization) return reply(401, 'Sign in again, then try deleting your account.');

  const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await asUser.auth.getUser();
  if (error || !data.user) return reply(401, 'Sign in again, then try deleting your account.');

  const appleId = appleAccountId(data.user);
  if (appleId) {
    const body = (await req.json().catch(() => ({}))) as {
      appleAuthorizationCode?: unknown;
      appleClientId?: unknown;
    };
    const problem = await revokeApple(appleId, body.appleAuthorizationCode, body.appleClientId).catch(
      () => APPLE_FAILED,
    );
    if (problem) return reply(400, problem);
  }

  const { error: deleteError } = await asUser.rpc('rpc_delete_my_account');
  if (deleteError) return reply(500, 'Couldn’t delete your account. Please try again.');

  const photosGone = await removePhotos(data.user.id).catch(() => false);
  if (!photosGone) {
    console.error(`delete-account: workout photos not removed for ${data.user.id}`);
  }

  if (REVENUECAT_SECRET) {
    const userId = data.user.id;
    const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${REVENUECAT_SECRET}` },
    }).catch(() => null);
    // 404: never subscribed, nothing to remove. Anything else leaves a
    // RevenueCat customer behind for an account that no longer exists; the
    // account itself is already gone, so log the id for removal by hand.
    if (!res || (!res.ok && res.status !== 404)) {
      console.error(`delete-account: RevenueCat customer not removed for ${userId} (status ${res?.status ?? 'network'})`);
    }
  }

  return reply(200, 'Deleted');
});
