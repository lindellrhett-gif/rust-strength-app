/**
 * The AI coach (store/COACH.md, migration 0040). One call answers one thing:
 *   { kind: 'chat', message, timeZone }        a chat message
 *   { kind: 'workout_note', workoutId, timeZone }  the note after a workout
 *   { kind: 'weekly', timeZone }               the Monday check-in
 *
 * Order matters:
 * 1. The caller's login is checked, and everything about them is read with
 *    that login, so row-level security keeps the coach to their own data.
 * 2. A note or check-in that already exists is returned as it is: one each.
 * 3. coach_reserve checks Pro, consent and the caps (rolling 24 hours and 30
 *    days) and records the call under a lock (service role only), before any
 *    heavy work. A note or check-in is made once: if it was deleted, it isn't
 *    made again. A call the AI fails to answer is deleted again, so it
 *    doesn't use up the cap.
 * 4. Claude answers from a text summary of the last 8 weeks
 *    (rpc_coach_context). The summary is cached for the chat only.
 * 5. The answer is checked in code (checkReply): a calorie number in teen
 *    mode, a dose, or a very low calorie target gets one more try, then a
 *    safe answer. A message about self-harm gets crisis contacts with the
 *    answer, and with any refusal or error too (refusalMessage).
 * 6. Spend: answers are capped by kind (MAX_TOKENS) and earlier chat by
 *    length (HISTORY_CHARS). A call the AI may already have billed (a
 *    timed-out chat answer, or a first answer whose retry failed) still
 *    counts toward the cap, so failures can't be repeated for free.
 *
 * Secrets: ANTHROPIC_API_KEY (Supabase > Edge Functions > Secrets), never in
 * the app. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are
 * provided by Supabase. Deploy normally (JWT verification on):
 *   supabase functions deploy coach
 */
import Anthropic from 'npm:@anthropic-ai/sdk@1.8.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  checkReply,
  COACH_MODEL,
  COACH_SYSTEM,
  type CoachContext,
  CRISIS_NOTE,
  CUT_SHORT_NOTE,
  estimateCostUsd,
  formatContext,
  HISTORY_MESSAGES,
  historyMessages,
  kindTask,
  localToday,
  MAX_REPLY_CHARS,
  MAX_TOKENS,
  mentionsSelfHarm,
  parseCoachRequest,
  REFUSAL_REPLY,
  refusalMessage,
  RETRY_NOTE,
  reviewWeekStart,
  SAFE_REPLY,
  withCrisisContacts,
} from '../_shared/coach.ts';

const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;

const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anthropic = ANTHROPIC_KEY ? new Anthropic({ apiKey: ANTHROPIC_KEY, maxRetries: 1, timeout: 60_000 }) : null;

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** What the app shows for each reason coach_reserve can refuse. */
const REFUSED: Record<string, { status: number; message: string }> = {
  not_pro: { status: 403, message: 'The coach is part of Rust Strength Pro.' },
  no_consent: { status: 403, message: 'Turn on the coach first.' },
  limit_day: { status: 429, message: 'That’s all your coach messages for now. More within 24 hours.' },
  limit_month: { status: 429, message: 'That’s all your coach messages for this month. More in a few days.' },
  done_before: { status: 410, message: 'done_before' },
  bad_kind: { status: 400, message: 'Something went wrong. Update the app and try again.' },
};

interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/** The AI answered with no text: a failed call, which doesn't count. */
class EmptyAnswer extends Error {}

/** Adds a second call's tokens to the first's, so the cost covers both. */
function addUsage(total: Usage, more: Usage) {
  total.input_tokens += more.input_tokens;
  total.output_tokens += more.output_tokens;
  total.cache_read_input_tokens = (total.cache_read_input_tokens ?? 0) + (more.cache_read_input_tokens ?? 0);
  total.cache_creation_input_tokens = (total.cache_creation_input_tokens ?? 0) + (more.cache_creation_input_tokens ?? 0);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { message: 'Method not allowed' });
  if (!anthropic) return reply(500, { message: 'The coach isn’t set up yet.' });

  const authorization = req.headers.get('Authorization');
  if (!authorization) return reply(401, { message: 'Sign in again.' });
  const asUser = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoError } = await asUser.auth.getUser();
  if (whoError || !who.user) return reply(401, { message: 'Sign in again.' });
  const userId = who.user.id;

  const body = await req.json().catch(() => null);
  const request = parseCoachRequest(body);
  // What the person wrote, if it's a chat message, even one too long to send:
  // a refusal still carries crisis contacts if it's about self-harm.
  const written =
    body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string'
      ? ((body as { message: string }).message)
      : null;
  const refuse = (status: number, message: string, extra: Record<string, unknown> = {}) =>
    reply(status, { message: refusalMessage(message, written), ...extra });
  if (!request) return refuse(400, 'That message can’t be sent. Keep it under 1,000 characters.');

  // --- A note or check-in that already exists. ------------------------------
  const reviewWeek = request.kind === 'weekly' ? reviewWeekStart(localToday(request.timeZone)) : undefined;
  const findSaved = async () => {
    if (request.kind === 'chat') return null;
    const query = asUser.from('coach_messages').select('content').eq('kind', request.kind).eq('role', 'assistant');
    const { data } = await (request.kind === 'workout_note'
      ? query.eq('workout_id', request.workoutId)
      : query.eq('week_start', reviewWeek!)
    ).maybeSingle();
    return data?.content ?? null;
  };
  const saved = await findSaved();
  if (saved) return reply(200, { reply: saved, saved: true });

  // --- Pro, consent and the caps, then the call is counted. ------------------
  const { data: reserved, error: reserveError } = await admin
    .rpc('coach_reserve', {
      p_user: userId,
      p_kind: request.kind,
      p_workout: request.kind === 'workout_note' ? request.workoutId : null,
      p_week: reviewWeek ?? null,
    })
    .single<{ status: string; usage_id: string | null }>();
  if (reserveError || !reserved) return refuse(500, 'Couldn’t reach the coach. Try again.');
  if (reserved.status !== 'ok' || !reserved.usage_id) {
    const refused = REFUSED[reserved.status] ?? REFUSED.bad_kind;
    return refuse(refused.status, refused.message, { reason: reserved.status });
  }
  const usageId = reserved.usage_id;
  const release = () => admin.from('coach_usage').delete().eq('id', usageId);

  // --- The summary of their training, read as them. -------------------------
  const { data: ctxData, error: ctxError } = await asUser.rpc('rpc_coach_context', {
    p_tz: request.timeZone,
    p_workout: request.kind === 'workout_note' ? request.workoutId : null,
  });
  if (ctxError || !ctxData) {
    await release();
    return refuse(500, 'Couldn’t read your training. Try again.');
  }
  const context = ctxData as CoachContext;

  if (request.kind === 'workout_note') {
    const sets = context.focus_workout?.sets ?? [];
    // Not finished, not theirs, or its sets haven't reached the server yet:
    // the app asks again shortly.
    if (sets.length === 0) {
      await release();
      return reply(409, { message: 'not_ready', reason: 'not_ready' });
    }
    // Only warm-ups: nothing to write about.
    if (!sets.some((s) => !s.warmup)) {
      await release();
      return reply(409, { message: 'no_working_sets', reason: 'no_working_sets' });
    }
  }

  // --- What Claude sees. ----------------------------------------------------
  let messages: { role: 'user' | 'assistant'; content: string }[];
  if (request.kind === 'chat') {
    const { data: rows } = await asUser
      .from('coach_messages')
      .select('role, content')
      .eq('kind', 'chat')
      .order('created_at', { ascending: false })
      .limit(HISTORY_MESSAGES);
    const earlier = historyMessages(((rows ?? []) as { role: 'user' | 'assistant'; content: string }[]).reverse());
    messages = [...earlier, { role: 'user', content: request.message }];
  } else {
    messages = [{ role: 'user', content: kindTask(request.kind) }];
  }

  const askedAt = new Date();
  const summary = formatContext(context, { reviewWeek });
  // The summary is cached only for the chat, where the next question often
  // follows within five minutes. A note or a check-in is made once, so a
  // cache write (1.25 times the input price) would never be read back.
  const summaryBlock =
    request.kind === 'chat'
      ? { type: 'text', text: summary, cache_control: { type: 'ephemeral' } }
      : { type: 'text', text: summary };

  /** One answer from Claude; `retry` says which check the last one failed. */
  const ask = async (retry?: string) => {
    const response = await anthropic.beta.messages.create({
      model: COACH_MODEL,
      max_tokens: MAX_TOKENS[request.kind],
      // Short answers from data that's already summarised: low effort is
      // plenty, and keeps replies quick and cheap.
      output_config: { effort: 'low' },
      // If a question is declined, the API retries it on a fallback model
      // within the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [
        { type: 'text', text: COACH_SYSTEM },
        summaryBlock,
        ...(retry ? [{ type: 'text', text: retry }] : []),
      ],
      messages,
    } as Parameters<typeof anthropic.beta.messages.create>[0]);
    const blocks = (response.content as { type: string; text?: string }[]).filter((b) => b.type === 'text');
    return { response, text: blocks.map((b) => b.text ?? '').join('').trim() };
  };

  // A message about self-harm: its answer always ends with crisis contacts.
  const crisis = request.kind === 'chat' && mentionsSelfHarm(request.message);
  let text: string;
  let problem: string | null = null;
  // Set once the AI has answered, so a later failure still records the cost.
  let usage: Usage | null = null;
  let model: string = COACH_MODEL;
  const recordUsage = (u: Usage) =>
    admin
      .from('coach_usage')
      .update({
        model,
        input_tokens: u.input_tokens,
        output_tokens: u.output_tokens,
        cache_read_tokens: u.cache_read_input_tokens ?? 0,
        cache_write_tokens: u.cache_creation_input_tokens ?? 0,
        cost_usd: estimateCostUsd(u, model),
      })
      .eq('id', usageId);
  try {
    let { response, text: answer } = await ask();
    usage = { ...(response.usage as Usage) };
    model = response.model;
    // The safety checks in code (checkReply): a clear break gets one more
    // try with the rule spelled out, then a safe answer instead.
    if (response.stop_reason !== 'refusal' && answer.length > 0) {
      const first = checkReply(answer, { adult: context.adult });
      if (first) {
        problem = first;
        ({ response, text: answer } = await ask(RETRY_NOTE[first]));
        addUsage(usage, response.usage as Usage);
        if (response.stop_reason !== 'refusal' && checkReply(answer, { adult: context.adult })) {
          answer = SAFE_REPLY;
        }
      }
    }

    text = answer;
    if (response.stop_reason === 'refusal') {
      text = REFUSAL_REPLY;
    } else if (text.length === 0) {
      // Nothing to show: treat it as a failed call, which doesn't count.
      throw new EmptyAnswer(`empty answer (${response.stop_reason})`);
    } else if (response.stop_reason === 'max_tokens' && text !== SAFE_REPLY) {
      // Room for the note saying so, and for the crisis contacts after it.
      const room = MAX_REPLY_CHARS - CUT_SHORT_NOTE.length - (crisis ? CRISIS_NOTE.length : 0);
      text = text.slice(0, room) + CUT_SHORT_NOTE;
    }
    // Crisis contacts go with any answer to a message about self-harm, even
    // if the coach left them out or declined, and are never cut off.
    if (crisis) text = withCrisisContacts(text, MAX_REPLY_CHARS);

    await recordUsage(usage);
    if (problem) console.warn('coach: an answer failed a safety check and was asked again', problem);
  } catch (e) {
    const timedOut = e instanceof Anthropic.APIConnectionTimeoutError;
    if (usage && !(e instanceof EmptyAnswer)) {
      // The first answer came back (and was billed); the retry failed. A note
      // or check-in keeps its cost but not its workout or week, so it can be
      // made again.
      await recordUsage(usage);
      if (request.kind !== 'chat') {
        await admin.from('coach_usage').update({ workout_id: null, week_start: null }).eq('id', usageId);
      }
    } else if (!(timedOut && request.kind === 'chat')) {
      // Refused or unreachable: nothing was billed, so it doesn't count. A
      // note or check-in that timed out is let go too, or it could never be
      // made again; its answers are short enough that it shouldn't happen.
      await release();
    }
    // A chat answer that timed out stays counted (its tokens unknown): the
    // AI may have billed it, and asking again for free could be repeated.
    const status = e instanceof Anthropic.APIError ? e.status : undefined;
    console.error('coach: Claude call failed', status ?? '', timedOut ? 'timeout' : '', e instanceof Error ? e.message : '');
    return refuse(502, 'The coach couldn’t answer just now. Try again in a minute.');
  }
  text = text.slice(0, MAX_REPLY_CHARS);

  // Turned off while the AI was answering: nothing is saved after that.
  const { data: still } = await admin
    .from('profiles')
    .select('coach_consented_at')
    .eq('user_id', userId)
    .maybeSingle<{ coach_consented_at: string | null }>();
  if (!still?.coach_consented_at) {
    return refuse(REFUSED.no_consent.status, REFUSED.no_consent.message, { reason: 'no_consent' });
  }

  // --- Saved, so the chat and the cards come back next time. ----------------
  if (request.kind === 'chat') {
    const { error } = await admin.from('coach_messages').insert([
      { user_id: userId, kind: 'chat', role: 'user', content: request.message, created_at: askedAt.toISOString() },
      { user_id: userId, kind: 'chat', role: 'assistant', content: text, created_at: new Date().toISOString() },
    ]);
    if (error) {
      console.error('coach: could not save the chat', error.message);
      // The answer is still shown; the app keeps it on screen.
      return reply(200, { reply: text, saved: false, stored: false });
    }
  } else {
    const { error } = await admin.from('coach_messages').insert({
      user_id: userId,
      kind: request.kind,
      role: 'assistant',
      content: text,
      workout_id: request.kind === 'workout_note' ? request.workoutId : null,
      week_start: request.kind === 'weekly' ? reviewWeek : null,
    });
    // Two at once: the other one was saved first, so show that.
    if (error?.code === '23505') {
      const first = await findSaved();
      if (first) return reply(200, { reply: first, saved: true });
    } else if (error) {
      console.error('coach: could not save the note', error.message);
      // Let it go, so it can be made again next time; this answer is still shown.
      await release();
      return reply(200, { reply: text, saved: false, stored: false });
    }
  }

  return reply(200, { reply: text, saved: false, stored: true });
});
