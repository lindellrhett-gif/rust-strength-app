import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { qk } from '@/lib/queryClient';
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

/**
 * Saves the starter presets from the first-run answers and plans them on the
 * calendar (src/domain/firstWeek.ts). Needs a connection, like saving any
 * preset: with none it fails at once rather than waiting, and it is never
 * retried by itself, since a retry after a lost answer would save the presets
 * twice. If a step fails, the presets it already made are deleted again
 * (their exercises go with them), so trying again starts clean. A preset with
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
      const ids: (string | null)[] = [];
      const made: string[] = [];
      try {
        for (const preset of input.presets) {
          if (preset.items.length === 0) {
            ids.push(null);
            continue;
          }
          const { data, error } = await supabase
            .from('workout_templates')
            .insert({ user_id: userId!, name: preset.name, note: null })
            .select('id')
            .single();
          if (error) throw error;
          made.push(data.id);
          const rows = preset.items.map((item, i) => ({
            template_id: data.id,
            exercise_id: item.exerciseId,
            order_index: i,
            target_sets: item.targetSets,
            target_rep_low: item.targetRepLow,
            target_rep_high: item.targetRepHigh,
          }));
          const ins = await supabase.from('template_exercises').insert(rows);
          if (ins.error) throw ins.error;
          ids.push(data.id);
        }

        // One insert, so the sessions are planned all together or not at all.
        const plans = input.sessions.flatMap((s) => {
          const templateId = ids[s.preset];
          return templateId
            ? [{ user_id: userId!, scheduled_for: s.date, title: input.presets[s.preset].name, template_id: templateId }]
            : [];
        });
        if (plans.length > 0) {
          const { error } = await supabase.from('planned_sessions').insert(plans);
          if (error) throw error;
        }
      } catch (e) {
        if (made.length > 0) await supabase.from('workout_templates').delete().in('id', made);
        throw e;
      }
    },
    onSuccess: () => client.setQueryData(FIRST_WEEK_SAVED, true),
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
