import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useWeighIns } from './nutrition';
import { useProfile } from './profile';
import { useExercisePRs } from './stats';
import { latestWeighIn } from '@/domain/nutrition/settings';
import {
  computeStrengthScore,
  liftFamilyOf,
  resolveBodyweight,
  type StrengthScore,
  type StrengthSet,
  type TableChoice,
} from '@/domain/strengthScore';
import { qk } from '@/lib/queryClient';
import { setStrengthTable, useStrengthTable } from '@/lib/strengthTable';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

/**
 * Heaviest working sets asked for per exercise. The outlier check
 * (src/domain/strengthScore.ts pickBest) wants a few sessions below the best
 * to compare it with, and a day of near-max singles can fill a dozen.
 */
const SETS_PER_EXERCISE = 50;

/**
 * The heaviest working sets, by estimated max, of each exercise that counts
 * toward a main lift. The exercises come from the personal records list,
 * which only has the ones this person has logged. Imported workouts count.
 */
function useStrengthSets(unit: 'lb' | 'kg') {
  const { userId } = useAuth();
  const prs = useExercisePRs();
  const exercises = useMemo(
    () =>
      (prs.data ?? [])
        .filter((pr) => liftFamilyOf(pr.exerciseName) != null)
        .map((pr) => ({ id: pr.exerciseId, name: pr.exerciseName }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    [prs.data],
  );
  const query = useQuery({
    // The unit too: a unit change converts every set on the server.
    queryKey: [...qk.strengthSets, unit, exercises.map((e) => e.id).join(',')],
    enabled: !!userId && exercises.length > 0,
    queryFn: async (): Promise<StrengthSet[]> => {
      // Load type and equipment, so a custom "Squat" made as a bodyweight
      // exercise isn't taken for the barbell lift.
      const kinds = await supabase
        .from('exercises')
        .select('id, load_type, equipment')
        .in('id', exercises.map((e) => e.id));
      if (kinds.error) throw kinds.error;
      const kindById = new Map((kinds.data ?? []).map((k) => [k.id, k]));
      const lists = await Promise.all(
        exercises.map(async (exercise) => {
          const { data, error } = await supabase
            .from('sets')
            .select('id, workout_id, weight, reps, e1rm, added_weight, performed_at')
            .eq('exercise_id', exercise.id)
            .eq('is_warmup', false)
            .order('e1rm', { ascending: false })
            .limit(SETS_PER_EXERCISE);
          if (error) throw error;
          return (data ?? []).map<StrengthSet>((s) => ({
            id: s.id,
            exerciseId: exercise.id,
            exerciseName: exercise.name,
            workoutId: s.workout_id,
            weight: s.weight,
            reps: s.reps,
            e1rm: s.e1rm,
            addedWeight: s.added_weight,
            loadType: kindById.get(exercise.id)?.load_type ?? null,
            equipment: kindById.get(exercise.id)?.equipment ?? null,
            performedAt: s.performed_at,
          }));
        }),
      );
      return lists.flat();
    },
  });
  return {
    // Unknown until the records list is in: an empty list then would read as
    // "nothing logged".
    sets: !prs.data ? undefined : exercises.length === 0 ? [] : query.data,
    isLoading: prs.isLoading || (exercises.length > 0 && query.isLoading),
    isError: prs.isError || query.isError,
    refetch: async () => {
      await prs.refetch();
      if (exercises.length > 0) await query.refetch();
    },
  };
}

export interface StrengthScoreState {
  /** Null while loading, or when it couldn't load. */
  score: StrengthScore | null;
  isLoading: boolean;
  isError: boolean;
  /** The DOTS table choice on this phone: null when never asked. */
  choice: TableChoice | null;
  /** False until the choice has been read from the phone. */
  choiceLoaded: boolean;
  setChoice: (choice: TableChoice) => void;
  refetch: () => Promise<void>;
}

/**
 * The Strength Score, worked out on the phone from the main lifts' best sets,
 * the bodyweight (the profile's, else the latest weigh-in) and the DOTS table
 * chosen on this phone.
 */
export function useStrengthScore(): StrengthScoreState {
  const { userId } = useAuth();
  const profile = useProfile();
  const weighIns = useWeighIns();
  const unit = profile.data?.unit ?? 'lb';
  const strength = useStrengthSets(unit);
  const { choice, loaded } = useStrengthTable(userId);

  const latestKg = latestWeighIn(weighIns.data ?? [])?.kg ?? null;
  const profileBodyweight = profile.data?.body_weight ?? null;
  const table = choice === 'men' || choice === 'women' ? choice : null;
  const sets = strength.sets;

  const score = useMemo(() => {
    if (!profile.data || !sets) return null;
    return computeStrengthScore({
      sets,
      unit,
      bodyweight: resolveBodyweight({ profileBodyweight, unit, latestWeighInKg: latestKg }),
      table,
    });
  }, [profile.data, sets, unit, profileBodyweight, latestKg, table]);

  return {
    score,
    isLoading: profile.isLoading || strength.isLoading,
    isError: profile.isError || strength.isError,
    choice,
    choiceLoaded: loaded,
    setChoice: (next) => {
      if (userId) setStrengthTable(userId, next);
    },
    refetch: async () => {
      await Promise.all([profile.refetch(), weighIns.refetch(), strength.refetch()]);
    },
  };
}
