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
import type { ActivityRecord } from '@/domain/activities';
import { exerciseCaloriesForDay } from '@/domain/exercise';
import { goalFor, type NutritionGoal } from '@/domain/nutrition/totals';
import { addDays } from '@/domain/stats';
import { localMidnight, toLocalDateString } from '@/lib/dates';
import type { Json } from '@/lib/database.types';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useToday } from '@/lib/useToday';
import { useAuth } from '@/providers/AuthProvider';

import { useDiaryRange, useNutritionGoals, useNutritionSettings, useWeighIns } from './nutrition';
import { checkinFromRow, checkinToRow, goalToRow } from './nutritionRows';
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

/**
 * Activities logged from `from` to `to` (local dates), with calories, for
 * the exercise the diary adds back. By date, not the newest 100 the rest of
 * the app reads, so a busy month is counted whole. Under 'activities', so
 * logging or deleting one refreshes it.
 */
export function useActivitiesBetween(from: string, to: string) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: [...qk.activities, 'between', from, to] as const,
    enabled: !!userId && from <= to,
    queryFn: async (): Promise<ActivityRecord[]> => {
      const { data, error } = await supabase
        .from('activities')
        .select('id, kind, name, performed_at, duration_seconds, distance, distance_unit, steps, calories')
        // A day either side, since the local date is decided on the phone.
        .gte('performed_at', localMidnight(addDays(from, -1)).toISOString())
        .lt('performed_at', localMidnight(addDays(to, 2)).toISOString())
        .order('performed_at')
        .limit(2000);
      if (error) throw error;
      return (data ?? []).map((a) => ({
        id: a.id,
        kind: a.kind,
        name: a.name,
        performedAt: a.performed_at,
        durationSeconds: a.duration_seconds,
        distance: a.distance,
        distanceUnit: a.distance_unit,
        steps: a.steps,
        calories: a.calories,
      }));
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
 * Answer a check-in. Accepting also saves the suggested goal from today, in
 * the same transaction (rpc_answer_calorie_checkin), so the goal never
 * changes without its record. Answering twice the same day replaces it.
 */
export function useAnswerCheckin() {
  const { userId } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ record, goal }: { record: CalorieCheckin; goal: NutritionGoal | null }) => {
      if (record.decision === 'accepted' && !goal) throw new Error('There’s no suggestion to accept.');
      const { user_id: _checkinUser, ...checkin } = checkinToRow(record, userId!);
      const goalRow = record.decision === 'accepted' && goal ? goalToRow(goal, userId!, goal.macroMode ?? 'percent') : null;
      const { error } = await supabase.rpc('rpc_answer_calorie_checkin', {
        p_checkin: checkin as unknown as Json,
        p_goal: goalRow ? (goalRow as unknown as Json) : null,
      });
      if (error) throw error;
    },
    // Returned, so the mutation stays pending until the card knows it's answered.
    onSettled: (_d, _e, { record }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: qk.calorieCheckins }),
        record.decision === 'accepted' ? client.invalidateQueries({ queryKey: qk.nutritionGoals }) : null,
      ]),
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
  const activities = useActivitiesBetween(from, to);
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
