import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import type { PlannedSession } from '@/lib/database.types';
import { useAuth } from '@/providers/AuthProvider';

export function usePlannedSessions() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.planned,
    enabled: !!userId,
    queryFn: async (): Promise<PlannedSession[]> => {
      const { data, error } = await supabase
        .from('planned_sessions')
        .select('*')
        .order('scheduled_for');
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCreatePlannedSession() {
  const { userId } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      scheduledFor: string;
      title: string;
      note?: string;
      /** Optional preset whose exercises load when the session starts. */
      templateId?: string | null;
    }) => {
      const { error } = await supabase.from('planned_sessions').insert({
        user_id: userId!,
        scheduled_for: input.scheduledFor,
        title: input.title.trim() || 'Workout',
        note: input.note?.trim() || null,
        template_id: input.templateId ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: qk.planned }),
  });
}

export function useDeletePlannedSession() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('planned_sessions').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: qk.planned }),
  });
}

/**
 * Takes several plans off the calendar at once (their presets stay). Needs
 * a connection: with none it fails at once and says so. The error is shown
 * from here, since the screen that asked may have gone by then.
 */
export function useDeletePlannedSessions() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (ids: string[]) => {
      if (ids.length === 0) return;
      const { error } = await supabase.from('planned_sessions').delete().in('id', ids);
      if (error) throw error;
    },
    onError: () =>
      Alert.alert(
        'Couldn’t take them off your calendar',
        'Check your connection, then remove them on the Calendar. Until then Start loads them on their days.',
      ),
    onSettled: () => client.invalidateQueries({ queryKey: qk.planned }),
  });
}
