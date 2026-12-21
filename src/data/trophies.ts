import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { syncDailySteps } from '@/lib/dailySteps';
import { qk } from '@/lib/queryClient';
import { requestStepAccess } from '@/lib/steps';
import { stepsCountFrom } from '@/lib/stepsOwner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

import { useProfile } from './profile';

export interface TrophyTotals {
  runDistanceM: number;
  /** Daily steps shared, ever. */
  stepsTotal: number;
  reactionsReceived: number;
}

/**
 * What the running, steps and reactions trophies are worked out from. The
 * reactions count comes from the server because each reaction is visible only
 * to the person who left it.
 */
export function useMyTrophyTotals() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.trophyTotals,
    enabled: !!userId,
    queryFn: async (): Promise<TrophyTotals> => {
      const { data, error } = await supabase.rpc('rpc_my_trophy_totals');
      if (error) throw error;
      const row = data?.[0];
      return {
        runDistanceM: Number(row?.run_distance_m) || 0,
        stepsTotal: Number(row?.steps_total) || 0,
        reactionsReceived: Number(row?.reactions_received) || 0,
      };
    },
  });
}

/**
 * Turns sharing daily steps on or off. Turning it on asks for Motion &
 * Fitness first and fails if that's refused; turning it off deletes every
 * total already shared.
 */
export function useSetShareSteps() {
  const client = useQueryClient();
  const { userId } = useAuth();
  return useMutation({
    mutationFn: async (on: boolean) => {
      if (on) {
        const access = await requestStepAccess();
        // Android counts steps through Health Connect, once it's turned on (src/lib/steps.ts).
        if (access === 'unavailable') {
          throw new Error(
            Platform.OS === 'android'
              ? 'Turn on Count steps with Health Connect under Profile > Health Connect first.'
              : 'Rust Strength can’t count steps on this phone yet.',
          );
        }
        if (access !== 'granted') {
          throw new Error(
            Platform.OS === 'android'
              ? 'Allow steps for Rust Strength in Health Connect to share your steps.'
              : 'Allow Motion & Fitness for Rust Strength in Settings to share your steps.',
          );
        }
      }
      const { error } = await supabase.rpc('rpc_set_share_steps', { p_on: on });
      if (error) throw error;
      if (on && userId) await syncDailySteps(userId, { force: true });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: qk.profile });
      void client.invalidateQueries({ queryKey: qk.trophyTotals });
      void client.invalidateQueries({ queryKey: ['leaderboard'] });
    },
  });
}

/**
 * Keeps shared daily steps up to date: on launch and whenever the app comes
 * back, at most every few minutes, and only while sharing is on.
 */
export function useDailyStepsSync(): void {
  const client = useQueryClient();
  const { userId } = useAuth();
  const sharing = useProfile().data?.share_steps === true;
  // Notes when this account signed in on this phone, sharing or not, so
  // turning sharing on later still counts only its own days.
  useEffect(() => {
    if (userId) void stepsCountFrom(userId);
  }, [userId]);
  useEffect(() => {
    if (!sharing || !userId) return;
    const run = () => {
      void syncDailySteps(userId).then((uploaded) => {
        if (!uploaded) return;
        void client.invalidateQueries({ queryKey: qk.trophyTotals });
        void client.invalidateQueries({ queryKey: ['leaderboard'] });
      });
    };
    run();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run();
    });
    return () => sub.remove();
  }, [sharing, userId, client]);
}
