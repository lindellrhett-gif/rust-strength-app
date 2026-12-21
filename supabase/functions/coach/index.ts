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
 *    (rpc_coach_context), and for a chat message the sets so far of a
 *    workout they're in the middle of, in a block after it. The summary is
 *    cached for the chat only.
 * 5. The answer is checked in code (checkReply): a calorie number or
 *    weight-loss target in teen mode, a dose, or a very low calorie target
 *    gets one more try, then a safe answer. Teen mode applies if the profile
 *    says under 18 (or doesn't say), or if the person's own messages do
 *    (saysUnder18). A message about self-harm gets crisis contacts with the
 *    answer, and with any refusal or error too (refusalMessage), including
 *    "sign in again". The app also shows them itself when a message like
 *    that can't reach this function at all (_shared/crisis.ts).
 * 6. Spend: answers are capped by kind (MAX_TOKENS), earlier chat by length
 *    (HISTORY_CHARS) and the summary too (MAX_SUMMARY_CHARS). The SDK never
 *    retries by itself: a retried timeout could be billed twice. A call the
 *    AI may already have billed (timed out, cut off, answered but not saved,
 *    or a first answer whose retry failed) keeps its usage row, so it counts
 *    toward the caps and the spending ceiling in coach_reserve (migration
 *    0053). A note or check-in that wasn't saved loses only its workout or
 *    week, so it can be made again. Only an error the API answered with
 *    (nothing billed) gives the call back.
 * 7. Saved with coach_save_messages (migration 0053), under the same lock as
 *    turning the coach off: an answer that arrives after the coach was
 *    turned off (or off and on again), or after the chat was deleted, isn't
 *    saved.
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
  type CoachTraining,
  currentWorkout,
  CURRENT_WORKOUT_MAX_HOURS,
  CURRENT_WORKOUT_MAX_SETS,
  type CurrentSetRow,
  type CurrentWorkout,
  CUT_SHORT_NOTE,
  estimateCostUsd,
  formatContext,
  formatCurrentWorkout,
  goalConsentCovers,
  HISTORY_MESSAGES,
  historyMessages,
  kindTask,
  localToday,
  MAX_REPLY_CHARS,
  MAX_TOKENS,
  parseCoachRequest,
  REFUSAL_REPLY,
  RETRY_NOTE,
  reviewWeekStart,
  SAFE_REPLY,
  saysUnder18,
} from '../_shared/coach.ts';
import { CRISIS_NOTE, mentionsSelfHarm, refusalMessage, withCrisisContacts } from '../_shared/crisis.ts';

const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;

const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
// No automatic retries: the SDK would retry a timed-out call, which the API
// may already have billed. ask() below retries once itself, only for an error
// the API answered with (overloaded, rate limited), which isn't billed.
const anthropic = ANTHROPIC_KEY ? new Anthropic({ apiKey: ANTHROPIC_KEY, maxRetries: 0, timeout: 60_000 }) : null;

/** An error the API itself answered with: nothing was generated, so nothing was billed. */
function answeredWithError(e: unknown): boolean {
  return e instanceof Anthropic.APIError && typeof e.status === 'number';
}

/** Worth one more go: overloaded, rate limited or a server error. */
function retryable(e: unknown): boolean {
  return answeredWithError(e) && [429, 500, 502, 503, 529].includes((e as { status: number }).status);
}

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

/** Adds a second call's tokens to the first's, so the cost covers both. */
function addUsage(total: Usage, more: Usage) {
  total.input_tokens += more.input_tokens;
  total.output_tokens += more.output_tokens;
  total.cache_read_input_tokens = (total.cache_read_input_tokens ?? 0) + (more.cache_read_input_tokens ?? 0);
  total.cache_creation_input_tokens = (total.cache_creation_input_tokens ?? 0) + (more.cache_creation_input_tokens ?? 0);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { message: 'Method not allowed' });

  // Read first, so every refusal below, even "sign in again", still carries
  // crisis contacts if the message is about self-harm.
  const body = await req.json().catch(() => null);
  // What the person wrote, if it's a chat message, even one too long to send.
  const written =
    body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string'
      ? ((body as { message: string }).message)
      : null;
  const refuse = (status: number, message: string, extra: Record<string, unknown> = {}) =>
    reply(status, { message: refusalMessage(message, written), ...extra });

  if (!anthropic) return refuse(500, 'The coach isn’t set up yet.');
  const authorization = req.headers.get('Authorization');
  if (!authorization) return refuse(401, 'Sign in again.');
  const asUser = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoError } = await asUser.auth.getUser();
  if (whoError || !who.user) return refuse(401, 'Sign in again.');
  const userId = who.user.id;

  const request = parseCoachRequest(body);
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

  // The consent this call runs under. An answer is saved only if it's still
  // this one (coach_save_messages): turning the coach off and on again while
  // it's answering doesn't let the old answer back in.
  const { data: consent, error: consentError } = await admin
    .from('profiles')
    .select('coach_consented_at')
    .eq('user_id', userId)
    .maybeSingle<{ coach_consented_at: string | null }>();
  // Checked before anything is counted: a failed read would otherwise bill a
  // call whose answer could never be saved.
  if (consentError) return refuse(500, 'Couldn’t reach the coach. Try again.');
  const consentedAt = consent?.coach_consented_at ?? null;
  if (consentedAt == null) {
    return refuse(REFUSED.no_consent.status, REFUSED.no_consent.message, { reason: 'no_consent' });
  }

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
  /** Gives the call back: only when nothing can have been billed. */
  const release = () => admin.from('coach_usage').delete().eq('id', usageId);
  /**
   * Keeps a call that may have been billed, but lets a note or check-in that
   * wasn't saved be made again: its workout or week comes off the row.
   */
  const keepButFree = () =>
    request.kind === 'chat'
      ? Promise.resolve()
      : admin.from('coach_usage').update({ workout_id: null, week_start: null }).eq('id', usageId);

  // For a chat message, the workout they're in the middle of, read as them:
  // the summary holds finished workouts only, and the coach is a tap away
  // during one. Optional: a failed read leaves it out.
  const readCurrent = async (): Promise<CurrentWorkout | null> => {
    if (request.kind !== 'chat') return null;
    const since = new Date(Date.now() - CURRENT_WORKOUT_MAX_HOURS * 3_600_000).toISOString();
    // Filtered to their own rows as well as by row-level security, which may
    // let friends' rows through.
    const { data: open, error: openError } = await asUser
      .from('workouts')
      .select('id, name, started_at')
      .eq('user_id', userId)
      .is('ended_at', null)
      .gte('started_at', since)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string; name: string | null; started_at: string }>();
    if (openError) console.error('coach: open workout not read', openError.code, openError.message);
    if (!open) return null;
    // The newest sets, so a long workout shows what was just done.
    const { data: sets, error: setsError, count } = await asUser
      .from('sets')
      .select(
        'weight, reps, rpe, is_warmup, is_bodyweight, duration_seconds, added_weight, assist_weight, performed_at, exercise:exercises(name)',
        { count: 'exact' },
      )
      .eq('workout_id', open.id)
      .eq('user_id', userId)
      .order('performed_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(CURRENT_WORKOUT_MAX_SETS);
    if (setsError) {
      console.error('coach: open workout sets not read', setsError.code, setsError.message);
      return null;
    }
    return currentWorkout(open, (sets ?? []) as unknown as CurrentSetRow[], count);
  };

  // --- The summary of their training, read as them. -------------------------
  // With it, the first-run answers (migration 0060), read from the profile.
  // Sent only if they let the coach read them, under the consent this call
  // runs under (read again with them, in case it changed meanwhile).
  // Optional: a database without the columns yet, or a failed read, leaves
  // them out rather than failing the answer.
  const [{ data: ctxData, error: ctxError }, { data: training, error: trainingError }] = await Promise.all([
    asUser.rpc('rpc_coach_context', {
      p_tz: request.timeZone,
      p_workout: request.kind === 'workout_note' ? request.workoutId : null,
    }),
    asUser
      .from('profiles')
      .select(
        'training_goal, training_why, training_experience, training_days, coach_goal_consented_at, coach_consented_at',
      )
      .eq('user_id', userId)
      .maybeSingle<CoachTraining & { coach_goal_consented_at: string | null; coach_consented_at: string | null }>(),
  ]);
  // Read after the summary: a workout finished in between is then left out
  // of the in-progress block rather than shown twice (it may be in neither).
  const current = await readCurrent().catch((e) => {
    console.error('coach: open workout not read', e instanceof Error ? e.message : String(e));
    return null;
  });
  // 42703: no such column, before 0060 is applied. Anything else is worth a log line.
  if (trainingError && trainingError.code !== '42703') {
    console.error('coach: training answers not read', trainingError.code, trainingError.message);
  }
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
  // The recent chat goes with a chat message, and for any kind it's read for
  // anything the person said about their age.
  const { data: rows } = await asUser
    .from('coach_messages')
    .select('role, content')
    .eq('kind', 'chat')
    .order('created_at', { ascending: false })
    .limit(HISTORY_MESSAGES);
  const recent = ((rows ?? []) as { role: 'user' | 'assistant'; content: string }[]).reverse();
  let messages: { role: 'user' | 'assistant'; content: string }[];
  if (request.kind === 'chat') {
    messages = [...historyMessages(recent), { role: 'user', content: request.message }];
  } else {
    messages = [{ role: 'user', content: kindTask(request.kind) }];
  }

  // Teen mode, for the instructions and the checks alike, unless they said
  // they're 18 or older and nothing they've written since says otherwise.
  const theirWords = [...recent.filter((m) => m.role === 'user').map((m) => m.content), ...(request.kind === 'chat' ? [request.message] : [])];
  const adult = context.adult === true && !saysUnder18(theirWords);

  const answers =
    training && goalConsentCovers(consentedAt, training.coach_consented_at, training.coach_goal_consented_at)
      ? {
          training_goal: training.training_goal,
          training_why: training.training_why,
          training_experience: training.training_experience,
          training_days: training.training_days,
        }
      : null;
  const summary = formatContext({ ...context, adult, training: answers }, { reviewWeek });
  // The summary is cached only for the chat, where the next question often
  // follows within five minutes. A note or a check-in is made once, so a
  // cache write (1.25 times the input price) would never be read back.
  const summaryBlock =
    request.kind === 'chat'
      ? { type: 'text', text: summary, cache_control: { type: 'ephemeral' } }
      : { type: 'text', text: summary };
  // After the cached summary, so a new set or another minute doesn't undo the
  // cache (a set that's a new best ever still changes the summary's trends).
  const currentBlock = current ? [{ type: 'text', text: formatCurrentWorkout(current, context.unit) }] : [];

  /** One answer from Claude; `retry` says which check the last one failed. */
  const ask = async (retry?: string) => {
    try {
      return await askOnce(retry);
    } catch (e) {
      if (!retryable(e)) throw e;
      await new Promise((r) => setTimeout(r, 1500));
      return await askOnce(retry);
    }
  };
  const askOnce = async (retry?: string) => {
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
        ...currentBlock,
        ...(retry ? [{ type: 'text', text: retry }] : []),
      ],
      messages,
    } as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming);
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
      const first = checkReply(answer, { adult });
      if (first) {
        problem = first;
        ({ response, text: answer } = await ask(RETRY_NOTE[first]));
        addUsage(usage, response.usage as Usage);
        if (response.stop_reason !== 'refusal' && checkReply(answer, { adult })) {
          answer = SAFE_REPLY;
        }
      }
    }

    text = answer;
    if (response.stop_reason === 'refusal') {
      text = REFUSAL_REPLY;
    } else if (text.length === 0) {
      // Nothing to show: a failed call. It was billed, so it's recorded and
      // counts like any answered call (below).
      throw new Error(`empty answer (${response.stop_reason})`);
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
    if (usage) {
      // The AI answered (and billed it), but the retry failed or the answer
      // was empty. It keeps its cost; a note or check-in loses its workout
      // or week, so it can be made again.
      await recordUsage(usage);
      await keepButFree();
    } else if (answeredWithError(e)) {
      // The API answered with an error: nothing was billed, so it doesn't count.
      await release();
    } else {
      // Timed out, or the connection dropped: the AI may have billed it, and
      // asking again for free could be repeated. It stays counted with its
      // tokens unknown (coach_reserve prices it at the worst case); a note or
      // check-in can still be made again.
      await keepButFree();
    }
    const status = e instanceof Anthropic.APIError ? e.status : undefined;
    console.error('coach: Claude call failed', status ?? '', timedOut ? 'timeout' : '', e instanceof Error ? e.message : '');
    return refuse(502, 'The coach couldn’t answer just now. Try again in a minute.');
  }
  text = text.slice(0, MAX_REPLY_CHARS);

  // --- Saved, so the chat and the cards come back next time. ----------------
  // coach_save_messages takes the same lock as turning the coach off and
  // deleting the chat, so an answer can't land after either: turned off (or
  // off and on again) while it was answering, it isn't saved at all.
  const rowsToSave =
    request.kind === 'chat'
      ? [
          { kind: 'chat', role: 'user', content: request.message },
          { kind: 'chat', role: 'assistant', content: text },
        ]
      : [
          {
            kind: request.kind,
            role: 'assistant',
            content: text,
            workout_id: request.kind === 'workout_note' ? request.workoutId : null,
            week_start: request.kind === 'weekly' ? reviewWeek : null,
          },
        ];
  const { data: outcome, error: saveError } = await admin.rpc('coach_save_messages', {
    p_user: userId,
    p_consented_at: consentedAt,
    // Its usage row dates the question by the database's clock.
    p_usage_id: usageId,
    p_rows: rowsToSave,
  });
  if (outcome === 'no_consent') {
    // The answer was billed and stays counted, but it isn't shown or kept.
    await keepButFree();
    return refuse(REFUSED.no_consent.status, REFUSED.no_consent.message, { reason: 'no_consent' });
  }
  // A saved note: the one free note without Pro is used up (migration 0061),
  // even if its workout is deleted later. Before 0061 there's no column
  // (42703), which needs no log line. Tried up to three times: a stamp that
  // never lands lets coach_reserve treat the note as abandoned after 10
  // minutes, and someone without Pro would be offered a second free one.
  const delivered = async () => {
    if (request.kind !== 'workout_note') return;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const { error } = await admin
        .from('coach_usage')
        .update({ delivered_at: new Date().toISOString() })
        .eq('id', usageId);
      if (!error || error.code === '42703') return;
      console.error('coach: delivery not stamped', attempt, error.code, error.message);
      if (attempt < 3) await new Promise((r) => setTimeout(r, 250 * attempt));
    }
  };
  if (outcome === 'duplicate') {
    // Two at once: the other one was saved first, so show that.
    const first = await findSaved();
    if (first) return reply(200, { reply: first, saved: true });
  }
  if (saveError || outcome !== 'saved') {
    // 'cleared' (the chat was deleted while it answered) or a failed save:
    // the answer is still shown, and the app keeps it on screen. It stays
    // counted; a note or check-in can be made again, and since nothing kept
    // it, it isn't stamped delivered: without Pro, the free note is still there.
    if (saveError) console.error('coach: could not save', saveError.message);
    await keepButFree();
    return reply(200, { reply: text, saved: false, stored: false });
  }

  await delivered();
  return reply(200, { reply: text, saved: false, stored: true });
});
