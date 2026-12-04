/**
 * Deletes workout photo files that nothing uses any more (migration 0054):
 * replaced or removed photos the app couldn't delete, and the files of
 * deleted workouts and accounts. rpc_photo_cleanup_batch picks them: not any
 * workout's photo, not in an open report, not kept for staff (held after
 * its check, or in photo_evidence), and more than a day old.
 *
 * Run on a schedule (Supabase dashboard > Integrations > Cron, hourly), as a
 * POST with the header `x-cleanup-secret: <PHOTO_CLEANUP_SECRET>`. Each run
 * deletes up to 2,000 files and says how many, and how many failed. A file
 * that fails is skipped for the rest of the run and tried again next time.
 *
 * Secrets: PHOTO_CLEANUP_SECRET (any long random string, also put in the
 * cron job). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by
 * Supabase. Deploy without JWT verification, since the secret is the check:
 *   supabase functions deploy photo-cleanup --no-verify-jwt
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKET = 'workout-photos';
const BATCH = 100;
const MAX_BATCHES = 20;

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
  const secret = Deno.env.get('PHOTO_CLEANUP_SECRET');
  if (!secret) return reply(500, { message: 'PHOTO_CLEANUP_SECRET is not set' });
  if (!sameSecret(req.headers.get('x-cleanup-secret') ?? '', secret)) {
    return reply(401, { message: 'Unauthorized' });
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let deleted = 0;
  // Files this run couldn't delete, skipped from then on so one stuck file
  // can't hold up the rest.
  const skip: string[] = [];
  for (let round = 0; round < MAX_BATCHES; round += 1) {
    const { data, error } = await admin.rpc('rpc_photo_cleanup_batch', { p_limit: BATCH, p_skip: skip });
    if (error) {
      console.error(`photo-cleanup: couldn't list files: ${error.message}`);
      return reply(500, { deleted, failed: skip.length, message: 'list failed' });
    }
    const names = ((data ?? []) as { name: string }[]).map((r) => r.name);
    if (names.length === 0) break;
    const { data: removed, error: removeError } = await admin.storage.from(BUCKET).remove(names);
    const gone = new Set(removeError ? [] : (removed ?? []).map((o) => o.name));
    if (removeError) console.error(`photo-cleanup: remove failed: ${removeError.message}`);
    deleted += gone.size;
    for (const name of names) if (!gone.has(name)) skip.push(name);
  }
  const failed = skip.length;

  if (failed > 0) console.error(`photo-cleanup: ${failed} files not deleted`);
  return reply(200, { deleted, failed });
});
