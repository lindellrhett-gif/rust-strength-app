/**
 * Checks a workout photo with Claude and, if it passes, puts it on the
 * workout (0055). The only way a photo gets onto the friends feed. The app
 * uploads the file to its own folder of the workout-photo-uploads bucket,
 * then calls this with the workout and the upload.
 *
 *  1. rpc_photo_check_begin: the caller said they're 18 or older and agreed
 *     to the check, the upload is theirs and fresh, the workout is theirs
 *     and finished, and they're under 30 checks a day. It picks the
 *     published name and records the file as checking, which keeps it until
 *     a verdict is recorded. If it refuses, the upload is deleted.
 *  2. The upload is read once, decoded with limits, turned upright and
 *     encoded afresh (normalizeJpeg), and those bytes are written to the
 *     workout-photos bucket, which only the server can write to. The upload
 *     is then deleted.
 *  3. Claude looks at exactly those bytes (_shared/photoCheck.ts).
 *  4. rpc_photo_check_done records the verdict and acts on it in one step:
 *     an approved photo goes on the workout, unless a newer photo or a
 *     removal came since; a refused one is retired, and held for staff
 *     first if it may show a child at risk.
 *
 * If Claude can't be reached the check is recorded as failed and the app
 * says to try again. If the verdict can't be recorded, the file stays
 * 'checking' and shows up for staff (v_photo_checks_unresolved), so a
 * photo that should be held is never deleted.
 *
 * Answers: 200 { status: 'approved' } or { status: 'refused', message };
 * otherwise { status, message } with status 'consent' (403), 'limit' (429),
 * 'not_found' (404), 'superseded' (409), 'failed' (503) or 'error' (400 or
 * 500). The app treats any 5xx as unknown and asks rpc_photo_check_status.
 *
 * Secrets: ANTHROPIC_API_KEY (the coach's). SUPABASE_URL, SUPABASE_ANON_KEY
 * and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Deploy with JWT
 * verification on (the default): supabase functions deploy photo-check
 */
import Anthropic from 'npm:@anthropic-ai/sdk@1.8.0';
import { createClient } from 'npm:@supabase/supabase-js@2';
import jpeg from 'npm:jpeg-js@0.4.4';

import {
  CHECK_MESSAGES,
  PHOTO_CHECK_MAX_BYTES,
  PHOTO_CHECK_MODEL,
  PHOTO_CHECK_PROMPT,
  PHOTO_CHECK_SYSTEM,
  PHOTO_VERDICT_SCHEMA,
  bytesToBase64,
  normalizeJpeg,
  readCheckRequest,
  type JpegCodec,
  readVerdict,
  type CheckResponse,
  type PhotoVerdict,
} from '../_shared/photoCheck.ts';

const UPLOADS = 'workout-photo-uploads';
const PUBLISHED = 'workout-photos';

const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY');
const anthropic = ANTHROPIC_KEY ? new Anthropic({ apiKey: ANTHROPIC_KEY, maxRetries: 0, timeout: 30_000 }) : null;

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** An error the API answered with, as opposed to no answer at all. */
function retryable(e: unknown): boolean {
  const status = (e as { status?: unknown })?.status;
  return typeof status === 'number' && [429, 500, 502, 503, 529].includes(status);
}

async function askClaude(client: Anthropic, imageBase64: string): Promise<{ verdict: PhotoVerdict; model: string }> {
  const once = async () => {
    const response = await client.messages.create({
      model: PHOTO_CHECK_MODEL,
      max_tokens: 200,
      // A yes or no about one picture: no thinking needed, and it keeps the
      // check to a second or two.
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema: PHOTO_VERDICT_SCHEMA } },
      system: PHOTO_CHECK_SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } },
            { type: 'text', text: PHOTO_CHECK_PROMPT },
          ],
        },
      ],
    } as unknown as Anthropic.Messages.MessageCreateParamsNonStreaming);
    return { verdict: readVerdict(response as unknown as CheckResponse), model: response.model };
  };
  try {
    return await once();
  } catch (e) {
    if (!retryable(e)) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    return await once();
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { status: 'error', message: 'Method not allowed' });
  if (!anthropic) return reply(500, { status: 'error', message: CHECK_MESSAGES.notSetUp });

  const authorization = req.headers.get('Authorization');
  if (!authorization) return reply(401, { status: 'error', message: 'Sign in again to add a photo.' });
  const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoError } = await asUser.auth.getUser();
  if (whoError || !who.user) return reply(401, { status: 'error', message: 'Sign in again to add a photo.' });
  const userId = who.user.id;

  const request = readCheckRequest(await req.json().catch(() => null));
  if (!request) return reply(400, { status: 'error', message: 'Something went wrong. Update the app and try again.' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Consent, whose upload, the cap; the published name.
  const { data: begun, error: beginError } = await admin.rpc('rpc_photo_check_begin', {
    p_user_id: userId,
    p_workout_id: request.workoutId,
    p_upload_path: request.uploadPath,
    // Who submitted it, kept with the file for abuse reports: the whole
    // X-Forwarded-For list, since a client can forge its first entries and
    // only the ones Supabase's proxies added are trustworthy. The database
    // keeps only address characters.
    p_upload_ip: req.headers.get('x-forwarded-for')?.slice(0, 300) || null,
  });
  if (beginError) {
    // A check that never starts leaves no upload behind, so a refused start
    // can't pile up files.
    if (request.uploadPath.startsWith(`${userId}/`) && !beginError.message.includes('already checked')) {
      await admin.storage.from(UPLOADS).remove([request.uploadPath]);
    }
    if (beginError.message.includes('photo_check_consent')) {
      return reply(403, { status: 'consent', message: CHECK_MESSAGES.consent });
    }
    if (beginError.message.includes('photo_pro_required')) {
      return reply(403, { status: 'pro', message: CHECK_MESSAGES.pro });
    }
    if (beginError.message.includes('photo_check_limit')) {
      return reply(429, { status: 'limit', message: CHECK_MESSAGES.limit });
    }
    if (beginError.code === 'P0002' || beginError.code === '22023') {
      return reply(404, { status: 'not_found', message: CHECK_MESSAGES.notFound });
    }
    console.error(`photo-check: begin failed: ${beginError.message}`);
    return reply(500, { status: 'error', message: CHECK_MESSAGES.failed });
  }
  const { check_id: checkId, object_path: objectPath } = (begun as { check_id: number; object_path: string }[])[0];

  /**
   * Records the verdict and acts on it, trying twice. If both fail the file
   * stays 'checking', which keeps it and lists it for staff.
   */
  const finish = async (
    verdict: 'approved' | 'refused' | 'failed',
    category: string | null,
    model: string | null,
    size?: { width: number; height: number },
  ): Promise<string> => {
    const record = () =>
      admin.rpc('rpc_photo_check_done', {
        p_check_id: checkId,
        p_verdict: verdict,
        p_category: category,
        p_model: model,
        p_width: size?.width ?? null,
        p_height: size?.height ?? null,
      });
    let { data, error } = await record();
    if (error) {
      await new Promise((r) => setTimeout(r, 1000));
      ({ data, error } = await record());
    }
    if (error) {
      // The first try may have gone through with only its answer lost, so
      // the second was turned away: see what was recorded.
      const { data: done } = await admin
        .from('photo_checks')
        .select('verdict, outcome')
        .eq('id', checkId)
        .maybeSingle();
      const row = done as { verdict: string | null; outcome: string | null } | null;
      if (row?.outcome && (row.verdict === verdict || row.outcome === 'closed')) return row.outcome;
    }
    if (error) {
      console.error(
        `photo-check: couldn't record check ${checkId} (${verdict}/${category}); ${objectPath} stays checking for staff: ${error.message}`,
      );
      throw new Error('verdict not recorded');
    }
    return data as string;
  };

  try {
    // 2. The bytes that will be checked and, if they pass, shown.
    let raw: Uint8Array;
    try {
      const { data: blob, error: downloadError } = await admin.storage.from(UPLOADS).download(request.uploadPath);
      if (downloadError || !blob) throw new Error(downloadError?.message ?? 'no file');
      raw = new Uint8Array(await blob.arrayBuffer());
    } catch (e) {
      // The check has started, so it gets an outcome: failed, not checking.
      console.error(`photo-check: couldn't read ${request.uploadPath}: ${e instanceof Error ? e.message : String(e)}`);
      await finish('failed', null, null);
      return reply(500, { status: 'error', message: CHECK_MESSAGES.failed });
    }
    const clean = raw.byteLength <= PHOTO_CHECK_MAX_BYTES ? normalizeJpeg(raw, jpeg as unknown as JpegCodec) : null;
    if (!clean) {
      await finish('refused', 'other', null);
      await admin.storage.from(UPLOADS).remove([request.uploadPath]);
      return reply(200, { status: 'refused', message: CHECK_MESSAGES.unreadable });
    }
    const { error: publishError } = await admin.storage
      .from(PUBLISHED)
      .upload(objectPath, clean.bytes, { contentType: 'image/jpeg', upsert: false });
    if (publishError) {
      console.error(`photo-check: couldn't write ${objectPath}: ${publishError.message}`);
      await finish('failed', null, null);
      return reply(500, { status: 'error', message: CHECK_MESSAGES.failed });
    }
    // The upload isn't needed any more; photo-cleanup deletes it if this fails.
    await admin.storage.from(UPLOADS).remove([request.uploadPath]);

    // 3. Claude's look at those same bytes.
    let result: { verdict: PhotoVerdict; model: string };
    try {
      result = await askClaude(anthropic, bytesToBase64(clean.bytes));
    } catch (e) {
      console.error(`photo-check: Claude failed: ${e instanceof Error ? e.message : String(e)}`);
      await finish('failed', null, PHOTO_CHECK_MODEL);
      return reply(503, { status: 'failed', message: CHECK_MESSAGES.failed });
    }

    // 4. Recorded, and acted on.
    const outcome = await finish(result.verdict.verdict, result.verdict.category, result.model, clean);
    if (outcome === 'approved') return reply(200, { status: 'approved' });
    if (outcome === 'gone') return reply(404, { status: 'not_found', message: CHECK_MESSAGES.notFound });
    if (outcome === 'superseded') return reply(409, { status: 'superseded', message: CHECK_MESSAGES.superseded });
    // Staff closed the check while Claude looked (an escalation, say).
    if (outcome === 'closed') return reply(409, { status: 'closed', message: CHECK_MESSAGES.closed });
    console.log(`photo-check: refused (${result.verdict.category}) for ${userId}`);
    return reply(200, { status: 'refused', message: CHECK_MESSAGES.refused });
  } catch (e) {
    console.error(`photo-check: ${e instanceof Error ? e.message : String(e)}`);
    return reply(500, { status: 'error', message: CHECK_MESSAGES.failed });
  }
});
