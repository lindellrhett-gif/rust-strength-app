import { useMutation, useQueryClient } from '@tanstack/react-query';

import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type { StarterPreset } from '@/domain/firstWeek';
import { useAuth } from '@/providers/AuthProvider';

/**
 * Saves the starter presets from the first-run answers and plans them on the
 * calendar (src/domain/firstWeek.ts). Needs a connection, like saving any
 * preset. A preset with no exercises is skipped, with its sessions.
 */
export function useSetUpFirstWeek() {
  const { userId } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      presets: StarterPreset[];
      sessions: { date: string; preset: number }[];
    }): Promise<void> => {
      const ids: (string | null)[] = [];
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
    },
    onSettled: () => {
      client.invalidateQueries({ queryKey: qk.templates });
      client.invalidateQueries({ queryKey: qk.planned });
    },
  });
}
