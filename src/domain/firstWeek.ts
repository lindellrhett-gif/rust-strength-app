/**
 * A first week from the first-run answers (src/domain/trainingGoal.ts): a few
 * starter presets built by the workout generator from the equipment picked,
 * planned on the calendar for the next seven days. A new account otherwise
 * finishes the questions and lands on an empty Today with nothing to start.
 *
 * Pure: the presets are built from the exercise catalogue passed in, with no
 * history (a new account has none), so the set screen suggests weights once
 * the first sets are in.
 */

import { addDays, type MuscleGroup } from './stats';
import {
  generateWorkout,
  type Equipment,
  type Focus,
  type GeneratorExercise,
} from './generator';
import type { TrainingExperience } from './trainingGoal';

export interface StarterPresetPlan {
  name: string;
  focus: Focus;
}

export interface FirstWeekSplit {
  presets: StarterPresetPlan[];
  /** Days from today (0 = today), one per session, each with its preset's index. */
  sessions: { offset: number; preset: number }[];
}

/**
 * Session days spread over a week, starting today: 3 days is today, +2, +5
 * (a rest day between each); 6 days leaves one day off.
 */
export function dayOffsets(days: number): number[] {
  const d = Math.min(6, Math.max(1, Math.round(days)));
  return Array.from({ length: d }, (_, i) => Math.round((i * 7) / d));
}

/**
 * The split for a number of days a week: full body up to 3 days (and for
 * anyone new to lifting at 4 or more, who recovers better from it), upper and
 * lower at 4, push, pull and legs at 5 and 6. Null without an answer for days.
 */
export function firstWeekSplit(days: number | null, experience: TrainingExperience | null): FirstWeekSplit | null {
  if (days == null || !Number.isFinite(days) || days < 1) return null;
  const offsets = dayOffsets(days);
  const beginner = experience === 'new' || experience === 'under_1';

  let presets: StarterPresetPlan[];
  if (offsets.length === 1) presets = [{ name: 'Full body', focus: 'full-body' }];
  else if (offsets.length <= 3 || beginner) {
    presets = [
      { name: 'Full body A', focus: 'full-body' },
      { name: 'Full body B', focus: 'full-body' },
    ];
  } else if (offsets.length === 4) {
    presets = [
      { name: 'Upper body', focus: 'upper' },
      { name: 'Lower body', focus: 'lower' },
    ];
  } else {
    presets = [
      { name: 'Push day', focus: 'push' },
      { name: 'Pull day', focus: 'pull' },
      { name: 'Leg day', focus: 'lower' },
    ];
  }
  return {
    presets,
    sessions: offsets.map((offset, i) => ({ offset, preset: i % presets.length })),
  };
}

/**
 * The generator fills the least-trained muscle groups first. A new account
 * has trained none, so this stands in for a week of training to put the big
 * groups first: a full body session starts with chest, back and legs rather
 * than whatever a coin flip picks (calves and core, say). Lower is sooner.
 */
const STARTER_PRIORITY: Partial<Record<MuscleGroup, number>> = {
  chest: 0,
  back: 0,
  quads: 0,
  hamstrings: 1,
  glutes: 1,
  shoulders: 1,
  biceps: 2,
  triceps: 2,
  core: 3,
  calves: 3,
};

export interface StarterPreset {
  name: string;
  items: {
    exerciseId: string;
    exerciseName: string;
    targetSets: number;
    targetRepLow: number;
    targetRepHigh: number;
  }[];
}

/**
 * The presets themselves. Each one avoids the exercises already picked for
 * the presets before it where the catalogue allows, so Full body A and B
 * aren't the same session. Newer lifters get one exercise fewer. A preset
 * the equipment can't fill is left out (and its sessions with it, by the
 * caller); an empty list means nothing could be built.
 */
export function buildStarterPresets(input: {
  split: FirstWeekSplit;
  exercises: GeneratorExercise[];
  equipment: Equipment[];
  repRange: [number, number];
  experience: TrainingExperience | null;
}): StarterPreset[] {
  const beginner = input.experience === 'new' || input.experience === 'under_1';
  const exerciseCount = beginner ? 4 : 5;
  const used = new Set<string>();

  return input.split.presets.map((preset, i) => {
    const fresh = input.exercises.filter((e) => !used.has(e.id));
    const build = (exercises: GeneratorExercise[]) =>
      generateWorkout({
        exercises,
        availableEquipment: input.equipment,
        focus: preset.focus,
        exerciseCount,
        setsPerExercise: 3,
        targetRepLow: input.repRange[0],
        targetRepHigh: input.repRange[1],
        weekCoverage: STARTER_PRIORITY,
        historyByExercise: {},
        seed: i + 1,
      });
    let plan = build(fresh);
    // Too few left that haven't been used: repeat some rather than come up short.
    if (plan.items.length < exerciseCount) {
      const again = build(input.exercises);
      if (again.items.length > plan.items.length) plan = again;
    }
    for (const item of plan.items) used.add(item.exerciseId);
    return {
      name: preset.name,
      items: plan.items.map((item) => ({
        exerciseId: item.exerciseId,
        exerciseName: item.exerciseName,
        targetSets: item.sets,
        targetRepLow: item.repLow,
        targetRepHigh: item.repHigh,
      })),
    };
  });
}

/** The planned sessions: a date and the preset's index, for each session day. */
export function firstWeekDates(split: FirstWeekSplit, today: string): { date: string; preset: number }[] {
  return split.sessions.map((s) => ({ date: addDays(today, s.offset), preset: s.preset }));
}
