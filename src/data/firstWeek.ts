import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { qk } from '@/lib/queryClient';
import { newId } from '@/lib/ids';
import { supabase } from '@/lib/supabase';
import type { StarterPreset } from '@/domain/firstWeek';
import { useAuth } from '@/providers/AuthProvider';

/** Set once the first week is saved, so the card doesn't offer it twice. */
const FIRST_WEEK_SAVED = ['first-week', 'saved'] as const;

/** Whether "Add to my calendar" already went through on this phone. */
export function useFirstWeekSaved(): boolean {
  return (
    useQuery({
      queryKey: FIRST_WEEK_SAVED,
      queryFn: () => false,
      staleTime: Infinity,
      gcTime: Infinity,
    }).data ?? false
  );
}

/** The row ids for a setup, kept between tries (see useSetUpFirstWeek). */
const FIRST_WEEK_IDS = ['first-week', 'ids'] as const;
interface FirstWeekIds {
  /** By preset name, which is unique per account. */
  templates: Record<string, string>;
  /** By position in the week. */
  plans: string[];
}

/**
 * Saves the starter presets from the first-run answers and plans them on the
 * calendar (src/domain/firstWeek.ts). Needs a connection, like saving any
 * preset: with none it fails at once rather than waiting, and it is never
 * retried by itself.
 *
 * Every row's id is decided here and kept for the next try (presets by name,
 * sessions by place in the week), and each write replaces rows by id. So a
 * try whose answer was lost (saved, but the phone never heard) is finished by
 * the next one, even on another day, rather than doubled or stopped by the
 * preset names already being taken. A failed try removes everything any try
 * wrote, where it can, so giving up leaves no half-made week. A preset with
 * no exercises is skipped, with its sessions.
 *
 * The error is shown from here rather than from the button's own callback,
 * which React Query drops if the card has gone by the time it fails.
 */
export function useSetUpFirstWeek() {
  const { userId } = useAuth();
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (input: {
      presets: StarterPreset[];
      sessions: { date: string; preset: number }[];
    }): Promise<void> => {
      const before = client.getQueryData<FirstWeekIds>(FIRST_WEEK_IDS);
      const keys: FirstWeekIds = {
        templates: { ...before?.templates },
        plans: input.sessions.map((_, i) => before?.plans[i] ?? newId()),
      };
      for (const p of input.presets) keys.templates[p.name] ??= newId();
      // Rows an earlier try may have written that this one won't: their ids
      // stay remembered, so a failure below can still remove them.
      const stalePlans = (before?.plans ?? []).slice(input.sessions.length);
      keys.plans.push(...stalePlans);
      client.setQueryData(FIRST_WEEK_IDS, keys);

      const ids = input.presets.map((p) => (p.items.length > 0 ? keys.templates[p.name] : null));
      const used = new Set(ids.filter((id): id is string => id != null));
      const allTemplates = Object.values(keys.templates);

      // A preset of theirs may already have one of these names (unique per
      // account, any case): theirs stays, and the starter one gets a number.
      const { data: existing, error: namesError } = await supabase
        .from('workout_templates')
        .select('id, name')
        .eq('user_id', userId!);
      if (namesError) throw namesError;
      const taken = new Set(
        (existing ?? []).filter((t) => !allTemplates.includes(t.id)).map((t) => t.name.toLowerCase()),
      );
      const names = input.presets.map((p) => {
        let name = p.name;
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${p.name} ${n}`;
        taken.add(name.toLowerCase());
        return name;
      });
      try {
        const unusedTemplates = allTemplates.filter((id) => !used.has(id));
        if (unusedTemplates.length > 0) {
          const gone = await supabase.from('workout_templates').delete().in('id', unusedTemplates);
          if (gone.error) throw gone.error;
        }
        if (stalePlans.length > 0) {
          const gone = await supabase.from('planned_sessions').delete().in('id', stalePlans);
          if (gone.error) throw gone.error;
        }

        const templates = input.presets.flatMap((_, i) =>
          ids[i] ? [{ id: ids[i], user_id: userId!, name: names[i], note: null }] : [],
        );
        if (templates.length > 0) {
          const t = await supabase.from('workout_templates').upsert(templates, { onConflict: 'id' });
          if (t.error) throw t.error;
          // A try that got this far before has its exercises replaced, not doubled.
          const cleared = await supabase.from('template_exercises').delete().in('template_id', [...used]);
          if (cleared.error) throw cleared.error;
          const rows = input.presets.flatMap((preset, p) =>
            ids[p]
              ? preset.items.map((item, i) => ({
                  template_id: ids[p]!,
                  exercise_id: item.exerciseId,
                  order_index: i,
                  target_sets: item.targetSets,
                  target_rep_low: item.targetRepLow,
                  target_rep_high: item.targetRepHigh,
                }))
              : [],
          );
          const ins = await supabase.from('template_exercises').insert(rows);
          if (ins.error) throw ins.error;
        }

        // One write, so the sessions are planned all together or not at all.
        const plans = input.sessions.flatMap((s, i) => {
          const templateId = ids[s.preset];
          return templateId
            ? [
                {
                  id: keys.plans[i],
                  user_id: userId!,
                  scheduled_for: s.date,
                  title: names[s.preset],
                  template_id: templateId,
                },
              ]
            : [];
        });
        const unplanned = keys.plans.slice(0, input.sessions.length).filter((_, i) => !ids[input.sessions[i].preset]);
        if (unplanned.length > 0) {
          const gone = await supabase.from('planned_sessions').delete().in('id', unplanned);
          if (gone.error) throw gone.error;
        }
        if (plans.length > 0) {
          const { error } = await supabase.from('planned_sessions').upsert(plans, { onConflict: 'id' });
          if (error) throw error;
        }
      } catch (e) {
        await supabase.from('planned_sessions').delete().in('id', keys.plans);
        if (allTemplates.length > 0) await supabase.from('workout_templates').delete().in('id', allTemplates);
        throw e;
      }
    },
    onSuccess: () => {
      client.setQueryData(FIRST_WEEK_SAVED, true);
      client.removeQueries({ queryKey: FIRST_WEEK_IDS, exact: true });
    },
    onError: () =>
      Alert.alert(
        'Couldn’t set up your week',
        'Check your connection and try again. You can also make presets any time from Today.',
      ),
    onSettled: () => {
      client.invalidateQueries({ queryKey: qk.templates });
      client.invalidateQueries({ queryKey: qk.planned });
    },
  });
}
