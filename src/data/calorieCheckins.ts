/**
 * The adaptive goal's weekly check-in (migration 0066): the history, saving
 * an answer, and the estimate worked out from what the diary already has.
 *
 * The arithmetic is all in src/domain/nutrition/adaptive.ts. This gathers
 * its inputs (four weeks of food, the days marked complete, weigh-ins and
 * logged exercise, all from queries the diary already makes or small ones
 * like them) and works it out on the phone.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import {
  adaptiveEstimate,
  checkinDue,
  explainCheckin,
  intakeDays,
  previousEstimate,
  WINDOW_DAYS,
  type AdaptiveResult,
  type CalorieCheckin,
  type CheckinWeekday,
} from '@/domain/nutrition/adaptive';
import { exerciseCaloriesForDay } from '@/domain/exercise';
import { goalFor, type NutritionGoal } from '@/domain/nutrition/totals';
import { addDays } from '@/domain/stats';
import { toLocalDateString } from '@/lib/dates';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useToday } from '@/lib/useToday';
import { useAuth } from '@/providers/AuthProvider';

import { useActivities } from './activities';
import { useDiaryRange, useNutritionGoals, useNutritionSettings, useSaveNutritionGoal, useWeighIns } from './nutrition';
import { checkinFromRow, checkinToRow } from './nutritionRows';
import { useProfile } from './profile';

/** Newest first: two years of weekly check-ins is plenty to show. */
export function useCalorieCheckins() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.calorieCheckins,
    enabled: !!userId,
    queryFn: async (): Promise<CalorieCheckin[]> => {
      const { data, error } = await supabase
        .from('calorie_checkins')
        .select('*')
        .order('checkin_on', { ascending: false })
        .limit(104);
      if (error) throw error;
      return (data ?? []).map(checkinFromRow);
    },
  });
}

/** The days from `from` to `to` marked complete in the diary. */
export function useCompletedDays(from: string, to: string) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.completedDays(from, to),
    enabled: !!userId && from <= to,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase
        .from('diary_days')
        .select('day')
        .gte('day', from)
        .lte('day', to)
        .not('completed_at', 'is', null);
      if (error) throw error;
      return (data ?? []).map((d) => d.day);
    },
  });
}

/**
 * Answer a check-in: accepting saves the suggested goal from today first,
 * then the record, so a record of an acceptance always has its goal. Saving
 * twice the same day replaces the record.
 */
export function useAnswerCheckin() {
  const { userId } = useAuth();
  const client = useQueryClient();
  const saveGoal = useSaveNutritionGoal();
  return useMutation({
    mutationFn: async ({ record, goal }: { record: CalorieCheckin; goal: NutritionGoal | null }) => {
      if (record.decision === 'accepted') {
        if (!goal) throw new Error('There’s no suggestion to accept.');
        await saveGoal.mutateAsync({ goal, macroMode: goal.macroMode ?? 'percent' });
      }
      const { error } = await supabase
        .from('calorie_checkins')
        .upsert(checkinToRow(record, userId!), { onConflict: 'user_id,checkin_on' });
      if (error) throw error;
    },
    onSettled: () => client.invalidateQueries({ queryKey: qk.calorieCheckins }),
  });
}

export interface AdaptiveCheckin {
  /** Everything it needs has loaded. */
  ready: boolean;
  /** Adaptive mode is on. */
  on: boolean;
  /** The card shows today. */
  due: boolean;
  result: AdaptiveResult | null;
  lines: string[];
  today: string;
}

/** The check-in as it stands today, whether or not it is due. */
export function useAdaptiveCheckin(): AdaptiveCheckin {
  const today = useToday();
  const from = addDays(today, -WINDOW_DAYS);
  const to = addDays(today, -1);
  const settings = useNutritionSettings();
  const goals = useNutritionGoals();
  const on = settings.data?.goalMode === 'adaptive';
  const entries = useDiaryRange(from, to);
  const completed = useCompletedDays(from, to);
  const weighIns = useWeighIns();
  const activities = useActivities();
  const checkins = useCalorieCheckins();
  const profile = useProfile();

  const ready = !!(
    settings.data && goals.data && entries.data && completed.data && weighIns.data && activities.data && checkins.data && profile.data
  );

  return useMemo((): AdaptiveCheckin => {
    if (!ready || !settings.data) return { ready: false, on, due: false, result: null, lines: [], today };
    const s = settings.data;
    const totals = new Map<string, number>();
    for (const e of entries.data ?? []) totals.set(e.day, (totals.get(e.day) ?? 0) + (e.nutrients.kcal ?? 0));
    const acts = activities.data ?? [];
    const exerciseFor = (day: string) => exerciseCaloriesForDay(acts, day, (iso) => toLocalDateString(iso)).totalCalories;
    const history = checkins.data ?? [];
    const result = adaptiveEstimate({
      today,
      days: intakeDays(totals, new Set(completed.data), exerciseFor, from, to),
      weighIns: weighIns.data ?? [],
      settings: {
        heightCm: s.heightCm,
        birthYear: s.birthYear,
        sex: s.sex,
        activity: s.activity,
        weeklyChangeKg: s.weeklyChangeKg,
        goalWeightKg: s.goalWeightKg,
        addExercise: s.addExercise,
      },
      currentGoal: goalFor(goals.data ?? [], today),
      previous: previousEstimate(history, today),
    });
    const lines = explainCheckin(result, { weightUnit: profile.data?.unit ?? 'lb', energyUnit: s.energyUnit });
    const due = on && checkinDue(today, s.checkinWeekday as CheckinWeekday, history);
    return { ready: true, on, due, result, lines, today };
  }, [ready, on, today, from, to, settings.data, goals.data, entries.data, completed.data, weighIns.data, activities.data, checkins.data, profile.data]);
}
