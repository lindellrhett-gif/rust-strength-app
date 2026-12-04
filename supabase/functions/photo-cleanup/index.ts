/**
 * Deletes workout photo files nothing needs any more (migration 0054):
 *
 *  - Published files (workout-photos) retired an hour or more ago: replaced,
 *    removed, refused, or their workout or account deleted. Never one with
 *    an active hold (a report, or a child-safety refusal). Each file is
 *    claimed first (rpc_photo_cleanup_claim), which a report can't get past,
 *    then deleted through Storage, then its row dropped
 *    (rpc_photo_cleanup_done). A claim whose delete fails is tried again an
 *    hour later.
 *  - Upload leftovers (workout-photo-uploads) a day old
 *    (rpc_photo_upload_cleanup_batch). A file that fails is skipped for the
 *    rest of the run and tried again next time.
 *
 * Run on a schedule (Supabase dashboard > Integrations > Cron, hourly), as a
 * POST with the header `x-cleanup-secret: <PHOTO_CLEANUP_SECRET>`. Says how
 * many files went and how many failed.
 *
 * Secrets: PHOTO_CLEANUP_SECRET (any long random string, also put in the
 * cron job). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by
 * Supabase. Deploy without JWT verification, since the secret is the check:
 *   supabase functions deploy photo-cleanup --no-verify-jwt
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const PUBLISHED = 'workout-photos';
const UPLOADS = 'workout-photo-uploads';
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

  /** Deletes these files from a bucket; returns the ones that went. */
  const remove = async (bucket: string, names: string[]): Promise<Set<string>> => {
    const { data, error } = await admin.storage.from(bucket).remove(names);
    if (error) {
      console.error(`photo-cleanup: remove from ${bucket} failed: ${error.message}`);
      return new Set();
    }
    return new Set((data ?? []).map((o) => o.name));
  };

  let deleted = 0;
  let failed = 0;

  // Published files: claim, delete, then drop the rows.
  for (let round = 0; round < MAX_BATCHES; round += 1) {
    const { data, error } = await admin.rpc('rpc_photo_cleanup_claim', { p_limit: BATCH });
    if (error) {
      console.error(`photo-cleanup: couldn't claim files: ${error.message}`);
      return reply(500, { deleted, failed, message: 'claim failed' });
    }
    const names = ((data ?? []) as { name: string }[]).map((r) => r.name);
    if (names.length === 0) break;
    const gone = await remove(PUBLISHED, names);
    deleted += gone.size;
    failed += names.length - gone.size;
    if (gone.size > 0) {
      const { error: doneError } = await admin.rpc('rpc_photo_cleanup_done', { p_names: [...gone] });
      // The rows stay 'deleting' and are claimed again in an hour; the
      // claim drops a row whose file is already gone.
      if (doneError) console.error(`photo-cleanup: couldn't drop rows: ${doneError.message}`);
    }
    // Claimed files that didn't go aren't offered again for an hour, so the
    // next batch is new ones.
  }

  // Upload leftovers.
  const skip: string[] = [];
  for (let round = 0; round < MAX_BATCHES; round += 1) {
    const { data, error } = await admin.rpc('rpc_photo_upload_cleanup_batch', { p_limit: BATCH, p_skip: skip });
    if (error) {
      console.error(`photo-cleanup: couldn't list uploads: ${error.message}`);
      return reply(500, { deleted, failed: failed + skip.length, message: 'list failed' });
    }
    const names = ((data ?? []) as { name: string }[]).map((r) => r.name);
    if (names.length === 0) break;
    const gone = await remove(UPLOADS, names);
    deleted += gone.size;
    for (const name of names) if (!gone.has(name)) skip.push(name);
  }
  failed += skip.length;

  if (failed > 0) console.error(`photo-cleanup: ${failed} files not deleted`);
  return reply(200, { deleted, failed });
});
