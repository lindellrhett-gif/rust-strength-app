/**
 * Checks a workout photo with Claude and, if it passes, puts it on the
 * workout (0054). The only way a photo gets onto the friends feed: the app
 * uploads the file to its own folder, then calls this with the workout, the
 * file and its size.
 *
 *  1. rpc_photo_check_begin: the file is the caller's, for one of their
 *     finished workouts, uploaded, and they're under 30 checks a day. It
 *     records the check.
 *  2. Claude looks at the photo (_shared/photoCheck.ts) and says whether it
 *     suits the feed. The verdict is recorded (rpc_photo_check_done).
 *  3. Approved: rpc_set_workout_photo puts it on the workout and returns the
 *     photo it replaced, which the app deletes as the owner (so a file held
 *     for an open report stays held). Refused: the workout keeps any photo
 *     it had, and the file is deleted here, since nothing ever pointed at
 *     it. The exception is a photo that may show a child at risk, or one
 *     Claude's safety system declined: it's kept for staff to look at
 *     (v_photo_checks_held, legal/MODERATION.md).
 *
 * If Claude can't be reached the check is recorded as failed, the workout
 * is unchanged, and the app says to try again. The uploaded file is left for
 * photo-cleanup.
 *
 * Answers: 200 { status: 'approved', replaced } or { status: 'refused',
 * message }; 4xx/5xx { status, message } with status 'limit', 'not_found',
 * 'failed' or 'error'.
 *
 * Secrets: ANTHROPIC_API_KEY (the coach's). SUPABASE_URL, SUPABASE_ANON_KEY
 * and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Deploy with JWT
 * verification on (the default): supabase functions deploy photo-check
 */
import Anthropic from 'npm:@anthropic-ai/sdk@1.8.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  CHECK_MESSAGES,
  HELD_CATEGORIES,
  PHOTO_CHECK_MAX_BYTES,
  PHOTO_CHECK_MODEL,
  PHOTO_CHECK_PROMPT,
  PHOTO_CHECK_SYSTEM,
  PHOTO_VERDICT_SCHEMA,
  bytesToBase64,
  looksLikeJpeg,
  readCheckRequest,
  readVerdict,
  type CheckResponse,
  type PhotoVerdict,
} from '../_shared/photoCheck.ts';

const BUCKET = 'workout-photos';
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

  // 1. Whose file it is, and the daily cap.
  const { data: checkId, error: beginError } = await admin.rpc('rpc_photo_check_begin', {
    p_user_id: userId,
    p_workout_id: request.workoutId,
    p_object_path: request.path,
  });
  if (beginError) {
    if (beginError.message.includes('photo_check_limit')) {
      return reply(429, { status: 'limit', message: CHECK_MESSAGES.limit });
    }
    if (beginError.code === 'P0002' || beginError.code === '22023') {
      return reply(404, { status: 'not_found', message: CHECK_MESSAGES.notFound });
    }
    console.error(`photo-check: begin failed: ${beginError.message}`);
    return reply(500, { status: 'error', message: CHECK_MESSAGES.failed });
  }
  /** Records the verdict, trying twice: a held refusal is only kept once it's recorded. */
  const finish = async (verdict: 'approved' | 'refused' | 'failed', category: string | null, model: string | null) => {
    const record = () =>
      admin.rpc('rpc_photo_check_done', {
        p_check_id: checkId,
        p_verdict: verdict,
        p_category: category,
        p_model: model,
      });
    let { error } = await record();
    if (error) {
      await new Promise((r) => setTimeout(r, 1000));
      ({ error } = await record());
    }
    if (error) {
      // Loud, with the file, so a photo that should have been held can be
      // found in the logs before photo-cleanup deletes it a day later.
      const held = verdict === 'refused' && category !== null && HELD_CATEGORIES.includes(category);
      console.error(
        `photo-check: couldn't record check ${checkId} (${verdict}/${category})${held ? ` HOLD ${request.path}` : ''}: ${error.message}`,
      );
      throw new Error('verdict not recorded');
    }
  };
  const discard = async () => {
    const { error } = await admin.storage.from(BUCKET).remove([request.path]);
    if (error) console.error(`photo-check: couldn't delete refused file (photo-cleanup will): ${error.message}`);
  };

  try {
    // 2. Claude's look at it.
    const { data: blob, error: downloadError } = await admin.storage.from(BUCKET).download(request.path);
    if (downloadError || !blob) throw new Error(`download failed: ${downloadError?.message}`);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.byteLength > PHOTO_CHECK_MAX_BYTES || !looksLikeJpeg(bytes)) {
      await finish('refused', 'other', null);
      await discard();
      return reply(200, { status: 'refused', message: 'Couldn’t read that photo. Try another one.' });
    }

    let result: { verdict: PhotoVerdict; model: string };
    try {
      result = await askClaude(anthropic, bytesToBase64(bytes));
    } catch (e) {
      console.error(`photo-check: Claude failed: ${e instanceof Error ? e.message : String(e)}`);
      await finish('failed', null, PHOTO_CHECK_MODEL);
      return reply(503, { status: 'failed', message: CHECK_MESSAGES.failed });
    }
    await finish(result.verdict.verdict, result.verdict.category, result.model);

    if (result.verdict.verdict === 'refused') {
      console.log(`photo-check: refused (${result.verdict.category}) for ${userId}`);
      // Kept for staff if it may show a child at risk; deleted otherwise.
      if (!HELD_CATEGORIES.includes(result.verdict.category)) await discard();
      return reply(200, { status: 'refused', message: CHECK_MESSAGES.refused });
    }

    // 3. On the workout.
    const { data: replaced, error: setError } = await admin.rpc('rpc_set_workout_photo', {
      p_check_id: checkId,
      p_width: request.width,
      p_height: request.height,
    });
    if (setError) {
      if (setError.code === 'P0002') return reply(404, { status: 'not_found', message: CHECK_MESSAGES.notFound });
      throw new Error(`set failed: ${setError.message}`);
    }
    return reply(200, { status: 'approved', replaced: (replaced as string | null) ?? null });
  } catch (e) {
    console.error(`photo-check: ${e instanceof Error ? e.message : String(e)}`);
    // A check left without a verdict still counts toward the cap, so a
    // failing step can't be retried without limit.
    return reply(500, { status: 'error', message: CHECK_MESSAGES.failed });
  }
});
