import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import type { ProfileUpdate } from './mutationDefaults';
import { mk, ms, qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { deviceTimeZone } from '@/domain/coach';
import type { Profile } from '@/lib/database.types';
import { useAuth } from '@/providers/AuthProvider';

export type { ProfileUpdate };

export function useProfile() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.profile,
    enabled: !!userId,
    queryFn: async (): Promise<Profile> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('user_id', userId!)
        .single();
      if (error) throw error;
      return data;
    },
  });
}

/**
 * A change of body weight, stamped with the unit it was typed in (migration
 * 0053). If the unit is switched on another phone before a change queued
 * offline lands, the server converts it instead of reading 180 lb as 180 kg.
 */
export function bodyWeightPatch(bodyWeight: number | null, unit: 'lb' | 'kg' | undefined): ProfileUpdate {
  return unit ? { body_weight: bodyWeight, body_weight_entered_unit: unit } : { body_weight: bodyWeight };
}

export function useUpdateProfile() {
  const client = useQueryClient();
  // Counts this save too: it is still running while these callbacks run.
  const isLastSave = () => client.isMutating({ mutationKey: mk.updateProfile }) === 1;

  return useMutation<void, Error, ProfileUpdate, { previous: Profile | undefined }>({
    // The function itself is registered in mutationDefaults, so a change made
    // with no signal is finished after a restart rather than quietly dropped.
    mutationKey: mk.updateProfile,
    scope: ms.profile,
    // Shown straight away and undone if the save fails, so a number typed into
    // a row or a flipped switch doesn't snap back while the save is on its way.
    onMutate: async (patch) => {
      await client.cancelQueries({ queryKey: qk.profile });
      const previous = client.getQueryData<Profile>(qk.profile);
      if (previous) client.setQueryData<Profile>(qk.profile, { ...previous, ...patch } as Profile);
      return { previous };
    },
    onError: (_error, _patch, context) => {
      // With another save still going, this snapshot may hold that one's change
      // or miss it. The refetch once they have all finished puts things right.
      if (context?.previous && isLastSave()) client.setQueryData(qk.profile, context.previous);
    },
    onSettled: () => {
      // Waits for the last one: refetching sooner could bring back an old value
      // over a newer change, like a second equipment chip tapped in quick succession.
      if (isLastSave()) void client.invalidateQueries({ queryKey: qk.profile });
    },
  });
}

/**
 * Saves the phone's time zone on the profile when it changes (migration
 * 0051), so friends see a streak counted on this person's local days, as
 * their own screen counts it. Waits until the profile shows the server has
 * the column, and tries once per zone a launch, so a failed save doesn't
 * repeat.
 */
export function useSaveTimeZone() {
  const profile = useProfile();
  const update = useUpdateProfile();
  const tried = useRef<string | null>(null);
  const zone = deviceTimeZone();
  const current = profile.data;
  const hasColumn = !!current && 'time_zone' in current;
  const saved = current?.time_zone ?? null;
  const { mutate } = update;

  useEffect(() => {
    if (!hasColumn || saved === zone || tried.current === zone) return;
    tried.current = zone;
    mutate({ time_zone: zone });
  }, [hasColumn, saved, zone, mutate]);
}

/** Why a unit change can't be sent now, in words for the person. */
export class UnitChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnitChangeError';
  }
}

/**
 * Switches lb and kg and converts everything logged in the old unit with it
 * (rpc_change_unit, migration 0052), so 180 lb becomes 81.65 kg rather than
 * 180 kg. Sent straight away, never queued: it has to run on the server's
 * copy of every set, and not while writes made in the old unit are still
 * waiting to be sent.
 *
 * A server without migration 0052 gets the old profile change instead, so the
 * setting keeps working until it's applied.
 */
export function useChangeUnit() {
  const client = useQueryClient();
  const { userId } = useAuth();

  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (unit: 'lb' | 'kg') => {
      const { error } = await supabase.rpc('rpc_change_unit', { p_unit: unit });
      if (error?.code === 'PGRST202') {
        const { error: patchError } = await supabase.from('profiles').update({ unit }).eq('user_id', userId!);
        if (patchError) throw patchError;
        return;
      }
      if (error) {
        throw new UnitChangeError(
          /fetch|network/i.test(error.message) ? 'No connection. Try again when you’re back online.' : error.message,
        );
      }
    },
    // Every weight on screen was in the old unit.
    onSettled: () => client.invalidateQueries(),
  });
  /**
   * Refused while any other write is on its way, queued or retrying: it was
   * made in the old unit and would land after the conversion.
   */
  const change = (unit: 'lb' | 'kg', callbacks?: { onError?: (e: Error) => void }) => {
    const waiting = client
      .getMutationCache()
      .getAll()
      .some((m) => m.state.status === 'pending');
    if (waiting) {
      callbacks?.onError?.(
        new UnitChangeError('Some changes are still being sent. Try again once they have synced.'),
      );
      return;
    }
    mutation.mutate(unit, callbacks);
  };
  return { change, isPending: mutation.isPending };
}
