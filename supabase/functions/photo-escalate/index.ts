/**
 * Escalates a serious workout photo (0055, legal/MODERATION.md): for staff
 * only, when a photo may be child sexual abuse material or otherwise needs
 * keeping as evidence. In one run it:
 *
 *  1. opens a case (rpc_photo_case_open): the photo comes off its workout at
 *     once, and the case notes the owner, the check, every report and every
 *     hold on it, as they are now;
 *  2. copies the file to the workout-photo-evidence bucket, which nobody
 *     signed in to the app can reach;
 *  3. marks the case secured (rpc_photo_case_secured), which checks the
 *     copy is there and releases the original's holds (an open case that
 *     was keeping it notes the copy instead, 0059);
 *  4. deletes the original from workout-photos, so links already handed
 *     out stop working, and drops its row.
 *
 * If a step fails, run it again with the same path: an unsecured case is
 * picked up where it stopped. The case is then released only by staff, and
 * never before its preservation date.
 *
 * Call it from a terminal (it's not used by the app):
 *   curl -X POST https://<project>.supabase.co/functions/v1/photo-escalate \
 *     -H "x-staff-secret: <PHOTO_STAFF_SECRET>" -H "Content-Type: application/json" \
 *     -d '{"objectPath":"<photo_path>","note":"<why>"}'
 *
 * Secrets: PHOTO_STAFF_SECRET (a long random string, kept only by staff).
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
 * Deploy without JWT verification, since the secret is the check:
 *   supabase functions deploy photo-escalate --no-verify-jwt
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const PUBLISHED = 'workout-photos';
const EVIDENCE = 'workout-photo-evidence';
const PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}_[0-9a-z]{8,40}\.jpg$/;

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Compares without leaking how much of the secret matched. */
function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { message: 'Method not allowed' });
  const secret = Deno.env.get('PHOTO_STAFF_SECRET');
  if (!secret) return reply(500, { message: 'PHOTO_STAFF_SECRET is not set' });
  if (!sameSecret(req.headers.get('x-staff-secret') ?? '', secret)) {
    return reply(401, { message: 'Unauthorized' });
  }
  const body = (await req.json().catch(() => null)) as { objectPath?: unknown; note?: unknown } | null;
  const objectPath = typeof body?.objectPath === 'string' ? body.objectPath : '';
  const note = typeof body?.note === 'string' ? body.note.slice(0, 2000) : null;
  if (!PATH.test(objectPath)) return reply(400, { message: 'objectPath must be a workout-photos file name' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. The case, and the photo off the feed.
  const { data: opened, error: openError } = await admin.rpc('rpc_photo_case_open', {
    p_object_path: objectPath,
    p_note: note,
  });
  if (openError) return reply(409, { step: 'open', message: openError.message });
  const { case_id: caseId, evidence_path: evidencePath } = (
    opened as { case_id: number; evidence_path: string }[]
  )[0];

  // 2. The evidence copy. Already there from an earlier run is fine.
  const { error: copyError } = await admin.storage
    .from(PUBLISHED)
    .copy(objectPath, evidencePath, { destinationBucket: EVIDENCE });
  if (copyError && !/exists/i.test(copyError.message)) {
    return reply(500, {
      step: 'copy',
      caseId,
      message: `${copyError.message}. The photo is off the feed and held; run this again.`,
    });
  }

  // 3. Secured, once the database sees the copy.
  const { data: original, error: securedError } = await admin.rpc('rpc_photo_case_secured', { p_case_id: caseId });
  if (securedError) {
    return reply(500, {
      step: 'secure',
      caseId,
      message: `${securedError.message}. The photo is off the feed and held; run this again.`,
    });
  }

  // 4. The original goes, so links already handed out stop working.
  const { error: removeError } = await admin.storage.from(PUBLISHED).remove([original as string]);
  if (removeError) {
    // Claimed for deletion: photo-cleanup tries again within the hour.
    return reply(200, {
      caseId,
      evidencePath,
      warning: `The original couldn't be deleted yet (${removeError.message}); photo-cleanup will retry within the hour.`,
    });
  }
  await admin.rpc('rpc_photo_cleanup_done', { p_names: [original as string] });
  return reply(200, { caseId, evidencePath });
});
