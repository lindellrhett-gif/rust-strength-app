/**
 * Hand-written to match supabase/migrations/0001_init.sql + 0002_milestone2.sql,
 * in the same shape the Supabase CLI emits (Row/Insert/Update/Relationships).
 *
 * Regenerate the real thing once the schema is applied:
 *   npx supabase gen types typescript --project-id <ref> > src/lib/database.types.ts
 */

/** One post as rpc_friend_feed and rpc_friend_posts return it. */
export interface FeedRpcRow {
  subject_type: 'workout' | 'activity';
  subject_id: string;
  user_id: string;
  username: string;
  display_name: string | null;
  occurred_at: string;
  name: string | null;
  duration_seconds: number;
  volume: number;
  total_sets: number;
  total_reps: number;
  exercise_names: string[];
  record_count: number;
  activity_kind: string | null;
  distance: number | null;
  distance_unit: string | null;
  badge_ids: string[];
  // jsonb object keyed by reaction id, e.g. { fire: 3, strong: 1 }
  reaction_counts: Record<string, number>;
  my_reaction: string | null;
  route_preview: string | null;
  featured_trophies: string[];
  /** From migration 0035: the unit the author logs in. */
  unit?: string | null;
}

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type MG = Database['public']['Enums']['muscle_group'];
type EQ = Database['public']['Enums']['equipment_kind'];
type LT = Database['public']['Enums']['exercise_load_type'];

/** The label nutrients every food and diary row carries (migration 0027). */
type NutrientCols = {
  kcal: number;
  fat_g: number | null;
  sat_fat_g: number | null;
  trans_fat_g: number | null;
  cholesterol_mg: number | null;
  sodium_mg: number | null;
  carbs_g: number | null;
  fiber_g: number | null;
  sugars_g: number | null;
  added_sugars_g: number | null;
  protein_g: number | null;
  vitamin_d_mcg: number | null;
  calcium_mg: number | null;
  iron_mg: number | null;
  potassium_mg: number | null;
};
type NutrientInsert = { kcal: number } & Partial<Omit<NutrientCols, 'kcal'>>;
type FoodSourceCol = 'usda' | 'off' | 'user' | 'recipe';
/** A logged food as diary entries and saved-meal items both hold it. */
type DiaryItemCols = {
  food_id: string | null;
  source: FoodSourceCol | 'quick';
  barcode: string | null;
  name: string;
  brand: string | null;
  amount: number;
  unit: string;
  grams: number | null;
} & NutrientCols;
type DiaryItemInsert = {
  food_id?: string | null;
  source: FoodSourceCol | 'quick';
  barcode?: string | null;
  name: string;
  brand?: string | null;
  amount: number;
  unit: string;
  grams?: number | null;
} & NutrientInsert;

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          user_id: string;
          username: string;
          display_name: string | null;
          unit: 'lb' | 'kg';
          target_rep_low: number;
          target_rep_high: number;
          body_weight: number | null;
          equipment: EQ[];
          created_at: string;
          terms_accepted_at: string | null;
          terms_version: string | null;
          age_confirmed_at: string | null;
          username_chosen: boolean;
          share_workouts: boolean;
          /**
           * Migration 0030. Optional because the app tells "never chose"
           * (null) apart from "the backend has no such column yet" (absent).
           */
          share_choice_at?: string | null;
          rest_seconds: number;
          rest_auto: boolean;
          level_seen: number;
          share_steps: boolean;
          featured_trophies: string[];
          /**
           * Migration 0040, the AI coach. Optional for the same reason as
           * share_choice_at. null consent means never agreed, or turned off.
           */
          coach_consented_at?: string | null;
          coach_adult?: boolean | null;
          /**
           * Migration 0055: when they agreed to workout photos going to
           * Anthropic for the automatic check. Optional like share_choice_at.
           */
          photo_check_agreed_at?: string | null;
          /** Migration 0055: the photo-check notice version agreed to, and when they said they're 18 or older. Set only by rpc_agree_photo_check. */
          photo_check_notice?: number | null;
          photo_adult_at?: string | null;
          /**
           * Migration 0051: the phone's time zone, so friends' streaks count a
           * session on the athlete's local day. Optional like share_choice_at.
           */
          time_zone?: string | null;
          /** Migration 0053: when the coach chat was last deleted, so a late answer isn't saved into it. */
          coach_chat_cleared_at?: string | null;
          /**
           * Migration 0060: the first-run questions (src/domain/trainingGoal.ts).
           * Optional like share_choice_at; null answered_at means never answered.
           */
          training_goal?: 'strength' | 'muscle' | 'health' | 'sport' | 'comeback' | null;
          training_why?: 'confidence' | 'longevity' | 'energy' | 'sport' | 'prove' | null;
          training_experience?: 'new' | 'under_1' | 'one_to_3' | 'over_3' | null;
          training_days?: number | null;
          training_answered_at?: string | null;
          /** Migration 0060: when they agreed to the coach reading the answers. */
          coach_goal_consented_at?: string | null;
        };
        Insert: {
          user_id: string;
          username: string;
          display_name?: string | null;
          unit?: 'lb' | 'kg';
          target_rep_low?: number;
          target_rep_high?: number;
          body_weight?: number | null;
          equipment?: EQ[];
          created_at?: string;
        };
        Update: {
          username?: string;
          display_name?: string | null;
          unit?: 'lb' | 'kg';
          target_rep_low?: number;
          target_rep_high?: number;
          body_weight?: number | null;
          equipment?: EQ[];
          terms_accepted_at?: string | null;
          terms_version?: string | null;
          age_confirmed_at?: string | null;
          username_chosen?: boolean;
          share_workouts?: boolean;
          share_choice_at?: string | null;
          rest_seconds?: number;
          rest_auto?: boolean;
          level_seen?: number;
          featured_trophies?: string[];
          coach_consented_at?: string | null;
          coach_adult?: boolean | null;
          photo_check_agreed_at?: string | null;
          /** Migration 0055: the photo-check notice version agreed to, and when they said they're 18 or older. Set only by rpc_agree_photo_check. */
          photo_check_notice?: number | null;
          photo_adult_at?: string | null;
          time_zone?: string | null;
          /**
           * Migration 0053: the unit a body weight in this change was typed
           * in. The server converts it to the profile's unit and never stores
           * the stamp.
           */
          body_weight_entered_unit?: 'lb' | 'kg' | null;
          training_goal?: 'strength' | 'muscle' | 'health' | 'sport' | 'comeback' | null;
          training_why?: 'confidence' | 'longevity' | 'energy' | 'sport' | 'prove' | null;
          training_experience?: 'new' | 'under_1' | 'one_to_3' | 'over_3' | null;
          training_days?: number | null;
          training_answered_at?: string | null;
          /** Migration 0060: when they agreed to the coach reading the answers. */
          coach_goal_consented_at?: string | null;
          /**
           * Migration 0060: keep the rep range in this change only if the
           * stored one is still 6 to 8. Never stored.
           */
          training_rep_if_default?: boolean | null;
        };
        Relationships: [];
      };
      /** Migration 0040. Written only by the coach function. */
      coach_messages: {
        Row: {
          id: string;
          user_id: string;
          kind: 'chat' | 'workout_note' | 'weekly';
          role: 'user' | 'assistant';
          content: string;
          workout_id: string | null;
          week_start: string | null;
          created_at: string;
          /** Migration 0041: set by rpc_coach_report. */
          reported_at?: string | null;
          report_reason?: 'unsafe' | 'wrong' | 'other' | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      /**
       * Migration 0040: one row per call to the AI, written only by the coach
       * function. The app reads its own rows to tell whether the free workout
       * note (migration 0061) is still there.
       */
      coach_usage: {
        Row: {
          id: string;
          user_id: string;
          kind: 'chat' | 'workout_note' | 'weekly';
          created_at: string;
          workout_id: string | null;
          week_start: string | null;
          cost_usd: number | null;
          delivered_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      daily_steps: {
        Row: { user_id: string; day: string; steps: number; updated_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      gyms: {
        Row: { id: string; user_id: string; name: string; created_at: string };
        Insert: { id?: string; user_id: string; name: string; created_at?: string };
        Update: { name?: string };
        Relationships: [];
      };
      machines: {
        Row: {
          id: string;
          user_id: string;
          gym_id: string | null;
          label: string;
          increment: number;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          gym_id?: string | null;
          label: string;
          increment?: number;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          gym_id?: string | null;
          label?: string;
          increment?: number;
          notes?: string | null;
        };
        Relationships: [];
      };
      exercises: {
        Row: {
          id: string;
          user_id: string | null;
          name: string;
          muscle_group: MG;
          equipment: EQ | null;
          load_type: LT;
          is_custom: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          name: string;
          muscle_group: MG;
          equipment?: EQ | null;
          load_type?: LT;
          is_custom?: boolean;
          created_at?: string;
        };
        Update: { name?: string; muscle_group?: MG; equipment?: EQ | null; load_type?: LT };
        Relationships: [];
      };
      /** Migration 0062: each import call, for its rate limits. Written by rpc_import_workouts. */
      workout_import_calls: {
        Row: {
          id: string;
          user_id: string;
          called_at: string;
          source: string;
          workouts_sent: number;
          workouts_added: number;
          sets_added: number;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      workouts: {
        Row: {
          id: string;
          user_id: string;
          started_at: string;
          ended_at: string | null;
          note: string | null;
          name: string | null;
          created_at: string;
          /**
           * Migration 0062: where an imported workout came from; null for one
           * logged in the app. Written only by rpc_import_workouts and never
           * changed after, so not in Insert or Update. Optional until 0062 is
           * on the server.
           */
          import_source?: 'strong' | 'hevy' | 'rust_strength' | null;
          /** Migration 0062: what makes importing the same workout twice add nothing. */
          import_key?: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          started_at?: string;
          ended_at?: string | null;
          note?: string | null;
          name?: string | null;
          created_at?: string;
        };
        Update: {
          started_at?: string;
          ended_at?: string | null;
          note?: string | null;
          name?: string | null;
        };
        Relationships: [];
      };
      sets: {
        Row: {
          id: string;
          user_id: string;
          workout_id: string;
          exercise_id: string;
          machine_id: string | null;
          weight: number;
          reps: number;
          rpe: number | null;
          is_warmup: boolean;
          is_bodyweight: boolean;
          assist_weight: number | null;
          added_weight: number | null;
          duration_seconds: number | null;
          target_rep_low: number;
          target_rep_high: number;
          e1rm: number;
          order_index: number;
          performed_at: string;
          created_at: string;
          /**
           * Migration 0053: the unit the weights were entered in. Write-only:
           * the server converts them to the profile's unit and stores null.
           */
          entered_unit?: 'lb' | 'kg' | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          workout_id: string;
          exercise_id: string;
          machine_id?: string | null;
          weight: number;
          reps: number;
          rpe?: number | null;
          is_warmup?: boolean;
          is_bodyweight?: boolean;
          assist_weight?: number | null;
          added_weight?: number | null;
          duration_seconds?: number | null;
          target_rep_low?: number;
          target_rep_high?: number;
          e1rm?: number;
          order_index?: number;
          performed_at?: string;
          created_at?: string;
          entered_unit?: 'lb' | 'kg' | null;
        };
        Update: {
          machine_id?: string | null;
          weight?: number;
          reps?: number;
          rpe?: number | null;
          is_warmup?: boolean;
          is_bodyweight?: boolean;
          assist_weight?: number | null;
          added_weight?: number | null;
          duration_seconds?: number | null;
          e1rm?: number;
          order_index?: number;
          entered_unit?: 'lb' | 'kg' | null;
        };
        Relationships: [
          {
            foreignKeyName: 'sets_exercise_id_fkey';
            columns: ['exercise_id'];
            isOneToOne: false;
            referencedRelation: 'exercises';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sets_machine_id_fkey';
            columns: ['machine_id'];
            isOneToOne: false;
            referencedRelation: 'machines';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sets_workout_id_fkey';
            columns: ['workout_id'];
            isOneToOne: false;
            referencedRelation: 'workouts';
            referencedColumns: ['id'];
          },
        ];
      };
      planned_sessions: {
        Row: {
          id: string;
          user_id: string;
          scheduled_for: string;
          title: string;
          note: string | null;
          completed_workout_id: string | null;
          template_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          scheduled_for: string;
          title?: string;
          note?: string | null;
          completed_workout_id?: string | null;
          template_id?: string | null;
          created_at?: string;
        };
        Update: {
          scheduled_for?: string;
          title?: string;
          note?: string | null;
          completed_workout_id?: string | null;
          template_id?: string | null;
        };
        Relationships: [];
      };
      friendships: {
        Row: {
          id: string;
          requester_id: string;
          addressee_id: string;
          status: 'pending' | 'accepted';
          created_at: string;
          responded_at: string | null;
        };
        Insert: {
          id?: string;
          requester_id: string;
          addressee_id: string;
          status?: 'pending' | 'accepted';
          created_at?: string;
          responded_at?: string | null;
        };
        Update: { status?: 'pending' | 'accepted'; responded_at?: string | null };
        Relationships: [];
      };
      workout_templates: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: { name?: string; note?: string | null; updated_at?: string };
        Relationships: [];
      };
      template_exercises: {
        Row: {
          id: string;
          template_id: string;
          exercise_id: string;
          order_index: number;
          target_sets: number;
          target_rep_low: number;
          target_rep_high: number;
        };
        Insert: {
          id?: string;
          template_id: string;
          exercise_id: string;
          order_index?: number;
          target_sets?: number;
          target_rep_low?: number;
          target_rep_high?: number;
        };
        Update: {
          order_index?: number;
          target_sets?: number;
          target_rep_low?: number;
          target_rep_high?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'template_exercises_exercise_id_fkey';
            columns: ['exercise_id'];
            isOneToOne: false;
            referencedRelation: 'exercises';
            referencedColumns: ['id'];
          },
        ];
      };
      workout_exercises: {
        Row: {
          id: string;
          user_id: string;
          workout_id: string;
          exercise_id: string;
          order_index: number;
          target_sets: number;
          target_rep_low: number;
          target_rep_high: number;
          suggested_weight: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          workout_id: string;
          exercise_id: string;
          order_index?: number;
          target_sets?: number;
          target_rep_low?: number;
          target_rep_high?: number;
          suggested_weight?: number | null;
          created_at?: string;
        };
        Update: {
          order_index?: number;
          target_sets?: number;
          target_rep_low?: number;
          target_rep_high?: number;
          suggested_weight?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'workout_exercises_exercise_id_fkey';
            columns: ['exercise_id'];
            isOneToOne: false;
            referencedRelation: 'exercises';
            referencedColumns: ['id'];
          },
        ];
      };
      /** Migration 0064: the program an account follows (src/domain/programs). One row per account. */
      user_programs: {
        Row: {
          user_id: string;
          program_id: string;
          status: 'active' | 'paused';
          /** Weekdays, Sunday = 0. */
          training_days: number[];
          started_on: string;
          completed: number;
          last_session_on: string | null;
          current_workout_id: string | null;
          last_workout_id: string | null;
          unit: Database['public']['Enums']['weight_unit'];
          /** By program exercise key: LiftTarget in src/domain/programs/plan.ts. */
          targets: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          program_id: string;
          status?: 'active' | 'paused';
          training_days: number[];
          started_on: string;
          completed?: number;
          last_session_on?: string | null;
          current_workout_id?: string | null;
          last_workout_id?: string | null;
          unit: Database['public']['Enums']['weight_unit'];
          targets?: Json;
        };
        Update: {
          program_id?: string;
          status?: 'active' | 'paused';
          training_days?: number[];
          started_on?: string;
          completed?: number;
          last_session_on?: string | null;
          current_workout_id?: string | null;
          last_workout_id?: string | null;
          unit?: Database['public']['Enums']['weight_unit'];
          targets?: Json;
        };
        Relationships: [];
      };
      user_blocks: {
        Row: { id: string; blocker_id: string; blocked_id: string; created_at: string };
        Insert: { id?: string; blocker_id: string; blocked_id: string; created_at?: string };
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: 'user_blocks_blocked_id_fkey';
            columns: ['blocked_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['user_id'];
          },
        ];
      };
      /** Migration 0055: the photo on a finished workout. Read only; written through the rpcs. */
      workout_photos: {
        Row: {
          workout_id: string;
          user_id: string;
          object_path: string;
          width: number;
          height: number;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      user_reports: {
        Row: {
          id: string;
          reporter_id: string;
          reported_id: string;
          reason: Database['public']['Enums']['report_reason'];
          details: string | null;
          status: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          reporter_id: string;
          reported_id: string;
          reason?: Database['public']['Enums']['report_reason'];
          details?: string | null;
          status?: string;
          created_at?: string;
        };
        Update: { status?: string; details?: string | null };
        Relationships: [];
      };
      saved_routes: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          distance_m: number;
          from_activity_id: string | null;
          created_at: string;
        };
        Insert: never;
        Update: { name?: string };
        Relationships: [];
      };
      run_preferences: {
        Row: {
          user_id: string;
          auto_pause: boolean;
          audio_cues: boolean;
          share_default: boolean;
          map_default: 'private' | 'friends';
          weekly_goal_m: number | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          auto_pause?: boolean;
          audio_cues?: boolean;
          share_default?: boolean;
          map_default?: 'private' | 'friends';
          weekly_goal_m?: number | null;
          updated_at?: string;
        };
        Update: {
          auto_pause?: boolean;
          audio_cues?: boolean;
          share_default?: boolean;
          map_default?: 'private' | 'friends';
          weekly_goal_m?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      rest_days: {
        Row: {
          id: string;
          user_id: string;
          rest_date: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          rest_date: string;
          note?: string | null;
          created_at?: string;
        };
        Update: { rest_date?: string; note?: string | null };
        Relationships: [];
      };
      activities: {
        Row: {
          id: string;
          user_id: string;
          kind: Database['public']['Enums']['activity_kind'];
          name: string | null;
          performed_at: string;
          duration_seconds: number;
          distance: number | null;
          distance_unit: 'mi' | 'km' | 'm' | null;
          steps: number | null;
          calories: number | null;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind?: Database['public']['Enums']['activity_kind'];
          name?: string | null;
          performed_at?: string;
          duration_seconds: number;
          distance?: number | null;
          distance_unit?: 'mi' | 'km' | 'm' | null;
          steps?: number | null;
          calories?: number | null;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          kind?: Database['public']['Enums']['activity_kind'];
          name?: string | null;
          performed_at?: string;
          duration_seconds?: number;
          distance?: number | null;
          distance_unit?: 'mi' | 'km' | 'm' | null;
          steps?: number | null;
          calories?: number | null;
          note?: string | null;
        };
        Relationships: [];
      };
      profile_badges: {
        Row: {
          user_id: string;
          badge_id: string;
          granted_at: string;
          note: string | null;
        };
        // Awarded by the service role only — there is no insert policy for
        // signed-in users, so the app never writes this table.
        Insert: never;
        Update: never;
        Relationships: [];
      };
      feed_reactions: {
        Row: {
          id: string;
          subject_type: 'workout' | 'activity';
          subject_id: string;
          user_id: string;
          reaction: 'fire' | 'strong' | 'heavy' | 'respect';
          created_at: string;
        };
        Insert: {
          id?: string;
          subject_type: 'workout' | 'activity';
          subject_id: string;
          user_id: string;
          reaction: 'fire' | 'strong' | 'heavy' | 'respect';
          created_at?: string;
        };
        Update: { reaction?: 'fire' | 'strong' | 'heavy' | 'respect' };
        Relationships: [];
      };
      // --- Nutrition (0027) ---------------------------------------------------
      foods: {
        Row: {
          id: string;
          owner_id: string | null;
          source: FoodSourceCol;
          source_ref: string | null;
          barcode: string | null;
          name: string;
          brand: string | null;
          basis: '100g' | '100ml' | 'serving';
          serving_label: string | null;
          serving_g: number | null;
          serving_ml: number | null;
          servings: number | null;
          extra: Json;
          search: unknown;
          created_at: string;
        } & NutrientCols;
        Insert: {
          id?: string;
          owner_id: string;
          source: Exclude<FoodSourceCol, 'usda'>;
          source_ref?: string | null;
          barcode?: string | null;
          name: string;
          brand?: string | null;
          basis?: '100g' | '100ml' | 'serving';
          serving_label?: string | null;
          serving_g?: number | null;
          serving_ml?: number | null;
          servings?: number | null;
          extra?: Json;
          created_at?: string;
        } & NutrientInsert;
        Update: {
          name?: string;
          brand?: string | null;
          barcode?: string | null;
          basis?: '100g' | '100ml' | 'serving';
          serving_label?: string | null;
          serving_g?: number | null;
          serving_ml?: number | null;
          servings?: number | null;
          extra?: Json;
        } & Partial<NutrientCols>;
        Relationships: [];
      };
      food_portions: {
        Row: { id: string; food_id: string; label: string; grams: number; position: number };
        Insert: { id?: string; food_id: string; label: string; grams: number; position?: number };
        Update: { label?: string; grams?: number; position?: number };
        Relationships: [];
      };
      recipe_items: {
        Row: {
          id: string;
          recipe_id: string;
          position: number;
          food_id: string | null;
          name: string;
          amount: number;
          unit: string;
          grams: number | null;
        } & NutrientCols;
        Insert: {
          id?: string;
          recipe_id: string;
          position?: number;
          food_id?: string | null;
          name: string;
          amount: number;
          unit: string;
          grams?: number | null;
        } & NutrientInsert;
        Update: { position?: number; amount?: number; unit?: string; grams?: number | null } & Partial<NutrientCols>;
        Relationships: [];
      };
      diary_entries: {
        Row: DiaryItemCols & {
          id: string;
          user_id: string;
          day: string;
          meal: number;
          logged_at: string;
          created_at: string;
        };
        Insert: DiaryItemInsert & {
          id: string;
          user_id: string;
          day: string;
          meal: number;
          logged_at?: string;
          created_at?: string;
        };
        Update: {
          day?: string;
          meal?: number;
          amount?: number;
          unit?: string;
          grams?: number | null;
        } & Partial<NutrientCols>;
        Relationships: [];
      };
      saved_meals: {
        Row: { id: string; user_id: string; name: string; created_at: string };
        Insert: { id?: string; user_id: string; name: string; created_at?: string };
        Update: { name?: string };
        Relationships: [];
      };
      saved_meal_items: {
        Row: DiaryItemCols & { id: string; saved_meal_id: string; user_id: string; position: number };
        Insert: DiaryItemInsert & { id?: string; saved_meal_id: string; user_id: string; position?: number };
        Update: { position?: number; amount?: number; unit?: string; grams?: number | null } & Partial<NutrientCols>;
        Relationships: [];
      };
      diary_days: {
        Row: { user_id: string; day: string; note: string | null; completed_at: string | null };
        Insert: { user_id: string; day: string; note?: string | null; completed_at?: string | null };
        Update: { note?: string | null; completed_at?: string | null };
        Relationships: [];
      };
      water_logs: {
        Row: { id: string; user_id: string; day: string; ml: number; logged_at: string };
        Insert: { id: string; user_id: string; day: string; ml: number; logged_at?: string };
        Update: { ml?: number };
        Relationships: [];
      };
      body_weights: {
        Row: { id: string; user_id: string; measured_on: string; kg: number; created_at: string };
        Insert: { id?: string; user_id: string; measured_on: string; kg: number; created_at?: string };
        Update: { kg?: number };
        Relationships: [];
      };
      /** Migration 0065: one value of each kind a day, in cm (a percentage for body_fat). Only the owner reads or writes. */
      body_measurements: {
        Row: {
          id: string;
          user_id: string;
          measured_on: string;
          kind: BodyMeasurementKind;
          value: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          measured_on: string;
          kind: BodyMeasurementKind;
          value: number;
          created_at?: string;
        };
        Update: { value?: number };
        Relationships: [];
      };
      /** Migration 0065: private progress photos, seen only by the owner. Written only by rpc_save_progress_photo; the owner can read and delete. */
      progress_photos: {
        Row: {
          id: string;
          user_id: string;
          taken_on: string;
          pose: 'front' | 'side' | 'back';
          object_path: string;
          width: number;
          height: number;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      nutrition_goals: {
        Row: {
          id: string;
          user_id: string;
          starts_on: string;
          kcal: number;
          protein_g: number | null;
          carbs_g: number | null;
          fat_g: number | null;
          macro_mode: 'percent' | 'grams';
          targets: Json;
          meal_split: Json | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          starts_on: string;
          kcal: number;
          protein_g?: number | null;
          carbs_g?: number | null;
          fat_g?: number | null;
          macro_mode?: 'percent' | 'grams';
          targets?: Json;
          meal_split?: Json | null;
          created_at?: string;
        };
        Update: {
          kcal?: number;
          protein_g?: number | null;
          carbs_g?: number | null;
          fat_g?: number | null;
          macro_mode?: 'percent' | 'grams';
          targets?: Json;
          meal_split?: Json | null;
        };
        Relationships: [];
      };
      nutrition_settings: {
        Row: {
          user_id: string;
          meal_names: string[];
          energy_unit: 'kcal' | 'kj';
          add_exercise: boolean;
          net_carbs: boolean;
          water_goal_ml: number | null;
          height_cm: number | null;
          birth_year: number | null;
          sex_for_calculator: 'female' | 'male' | null;
          activity_level: 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active' | null;
          goal_weight_kg: number | null;
          weekly_change_kg: number | null;
          /** Migration 0066: adaptive goals and the check-in weekday (0 is Sunday). */
          goal_mode: 'fixed' | 'adaptive';
          checkin_weekday: number;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          meal_names?: string[];
          energy_unit?: 'kcal' | 'kj';
          add_exercise?: boolean;
          net_carbs?: boolean;
          water_goal_ml?: number | null;
          height_cm?: number | null;
          birth_year?: number | null;
          sex_for_calculator?: 'female' | 'male' | null;
          activity_level?: 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active' | null;
          goal_weight_kg?: number | null;
          weekly_change_kg?: number | null;
          goal_mode?: 'fixed' | 'adaptive';
          checkin_weekday?: number;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['nutrition_settings']['Insert']>;
        Relationships: [];
      };
      /** Migration 0066: the weekly adaptive-goal check-ins. */
      calorie_checkins: {
        Row: {
          id: string;
          user_id: string;
          checkin_on: string;
          decision: 'accepted' | 'kept';
          status: 'suggestion' | 'not_enough_data' | 'inconsistent';
          previous_kcal: number | null;
          suggested_kcal: number | null;
          expenditure_kcal: number | null;
          avg_intake_kcal: number | null;
          trend_kg_per_week: number | null;
          logged_days: number;
          weigh_ins: number;
          rate_kg_per_week: number;
          confidence: number;
          notes: string[];
          explanation: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          checkin_on: string;
          decision: 'accepted' | 'kept';
          status: 'suggestion' | 'not_enough_data' | 'inconsistent';
          previous_kcal?: number | null;
          suggested_kcal?: number | null;
          expenditure_kcal?: number | null;
          avg_intake_kcal?: number | null;
          trend_kg_per_week?: number | null;
          logged_days?: number;
          weigh_ins?: number;
          rate_kg_per_week?: number;
          confidence?: number;
          notes?: string[];
          explanation?: string;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['calorie_checkins']['Insert']>;
        Relationships: [];
      };
    };
    Views: {
      v_activity_totals: {
        Row: {
          user_id: string | null;
          total_seconds: number | null;
          total_activities: number | null;
          distinct_kinds: number | null;
        };
        Relationships: [];
      };
      v_exercise_prs: {
        Row: {
          user_id: string | null;
          exercise_id: string | null;
          exercise_name: string | null;
          muscle_group: MG | null;
          best_e1rm: number | null;
          best_weight: number | null;
          best_reps: number | null;
          best_set_volume: number | null;
          /** Migration 0062: bests from workouts logged in the app only (null if only imported). */
          earned_best_e1rm?: number | null;
          earned_best_weight?: number | null;
          earned_best_reps?: number | null;
        };
        Relationships: [];
      };
      v_all_time_totals: {
        Row: {
          user_id: string | null;
          volume: number | null;
          total_reps: number | null;
          total_sets: number | null;
          total_workouts: number | null;
          total_seconds: number | null;
          /** Migration 0062: the same totals without imported workouts (XP, level, trophies). */
          earned_volume?: number | null;
          earned_reps?: number | null;
          earned_sets?: number | null;
          earned_workouts?: number | null;
          earned_seconds?: number | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      /** Migration 0040: chat messages used in the last 24 hours and 30 days, and the caps. */
      rpc_coach_quota: {
        Args: Record<string, never>;
        Returns: { day_used: number; day_limit: number; month_used: number; month_limit: number };
      };
      /** Migration 0041: flags one of the coach's answers to the caller. */
      rpc_coach_report: {
        Args: { p_message: string; p_reason: 'unsafe' | 'wrong' | 'other' };
        Returns: undefined;
      };
      /** Migration 0055: takes the photo off your workout; its file is deleted by the server. */
      rpc_remove_workout_photo: { Args: { p_workout_id: string }; Returns: boolean };
      /** Migration 0055: how the check of one of your uploads went, for an answer that was lost. */
      rpc_photo_check_status: {
        Args: { p_upload_path: string };
        Returns: 'approved' | 'refused' | 'failed' | 'gone' | 'superseded' | 'closed' | 'checking' | null;
      };
      /** Migration 0055: you agree to workout photos going to Anthropic for the check. */
      rpc_agree_photo_check: { Args: { p_notice: number; p_adult: boolean }; Returns: string | null };
      /** Migration 0055: reports the photo you were shown on a friend's workout, by its file, and hides that workout's photos from you. Photos are put on a workout by the photo-check function, not the app. */
      rpc_report_workout_photo: {
        Args: { p_workout_id: string; p_object_path: string; p_details?: string | null };
        Returns: undefined;
      };
      /** Migration 0065: you say you're 18 or older, for photos (sets photo_adult_at). */
      rpc_confirm_photo_adult: { Args: { p_adult: boolean }; Returns: string | null };
      /** Migration 0065: puts an uploaded progress photo on a day and pose; returns the file it replaced, for the app to delete. */
      rpc_save_progress_photo: {
        Args: { p_taken_on: string; p_pose: 'front' | 'side' | 'back'; p_object_path: string; p_width: number; p_height: number };
        Returns: string | null;
      };
      /** Migration 0053: consent taken back and every coach message deleted, in one locked step. */
      rpc_coach_turn_off: { Args: Record<string, never>; Returns: undefined };
      /** Migration 0053: the coach chat deleted, so an answer still on its way isn't saved into it. */
      rpc_coach_delete_chat: { Args: Record<string, never>; Returns: undefined };
      /** Migration 0052: switches lb and kg and converts every stored weight. */
      rpc_change_unit: { Args: { p_unit: 'lb' | 'kg' }; Returns: undefined };
      rpc_save_run: {
        Args: {
          p_id: string;
          p_performed_at: string;
          p_source: 'gps' | 'manual' | 'treadmill';
          p_distance_m: number;
          p_moving_seconds: number;
          p_elapsed_seconds: number;
          p_distance_unit: 'mi' | 'km';
          p_name?: string | null;
          p_note?: string | null;
          p_elevation_gain_m?: number | null;
          p_elevation_loss_m?: number | null;
          p_calories?: number | null;
          p_effort?: number | null;
          p_splits?: Json;
          p_polyline?: string | null;
          p_alts?: number[] | null;
          p_times?: number[] | null;
          p_best_efforts?: Json;
          p_map_visibility?: 'private' | 'friends';
          p_steps?: number | null;
          p_distances?: number[] | null;
          p_moving_times?: number[] | null;
          p_route_id?: string | null;
        };
        Returns: string;
      };
      rpc_get_run: {
        Args: { p_activity_id: string };
        Returns: {
          id: string;
          name: string | null;
          note: string | null;
          performed_at: string;
          calories: number | null;
          steps: number | null;
          share_to_feed: boolean;
          distance_unit: 'mi' | 'km' | 'm' | null;
          source: 'gps' | 'manual' | 'treadmill';
          distance_m: number;
          moving_seconds: number;
          elapsed_seconds: number;
          elevation_gain_m: number | null;
          elevation_loss_m: number | null;
          effort: number | null;
          splits: Json;
          has_elevation: boolean;
          map_visibility: 'private' | 'friends';
          route_id: string | null;
          polyline: string | null;
          alts: number[] | null;
          times: number[] | null;
          best_efforts: Json;
          distances: number[] | null;
          moving_times: number[] | null;
        }[];
      };
      rpc_sync_daily_steps: { Args: { p_days: Json }; Returns: number };
      rpc_set_share_steps: { Args: { p_on: boolean }; Returns: undefined };
      rpc_profile_names: {
        Args: { p_ids: string[] };
        Returns: { user_id: string; username: string; display_name: string | null }[];
      };
      rpc_my_blocked_users: {
        Args: Record<string, never>;
        Returns: { id: string; blocked_id: string; username: string | null; created_at: string }[];
      };
      rpc_my_referrals: {
        Args: Record<string, never>;
        Returns: Json;
      };
      rpc_set_referrer: {
        Args: { p_username: string };
        Returns: string;
      };
      // Leagues (migration 0067). The jsonb shapes are in src/domain/leagues/types.ts.
      rpc_my_leagues: { Args: Record<string, never>; Returns: Json };
      rpc_league: { Args: { p_league_id: string }; Returns: Json };
      rpc_league_week: { Args: { p_league_id: string; p_week: number }; Returns: Json };
      rpc_league_lineup: { Args: { p_league_id: string; p_week: number }; Returns: Json };
      rpc_league_draft: { Args: { p_league_id: string }; Returns: Json };
      rpc_league_pool: { Args: { p_league_id: string }; Returns: Json };
      rpc_league_preview: { Args: { p_league_id: string | null; p_code: string | null }; Returns: Json };
      rpc_create_league: {
        Args: {
          p_name: string;
          p_team_name: string;
          p_season_weeks: number;
          p_draft_rounds: number;
          p_pick_seconds: number;
          p_consent: boolean;
          p_consent_version: string;
        };
        Returns: string;
      };
      rpc_join_league: {
        Args: {
          p_league_id: string | null;
          p_code: string | null;
          p_team_name: string;
          p_consent: boolean;
          p_consent_version: string;
        };
        Returns: string | null;
      };
      rpc_update_league: {
        Args: {
          p_league_id: string;
          p_name: string | null;
          p_season_weeks: number | null;
          p_draft_rounds: number | null;
          p_pick_seconds: number | null;
        };
        Returns: undefined;
      };
      rpc_invite_to_league: { Args: { p_league_id: string; p_user_id: string }; Returns: undefined };
      rpc_cancel_league_invite: { Args: { p_league_id: string; p_user_id: string }; Returns: undefined };
      rpc_decline_league_invite: { Args: { p_league_id: string }; Returns: undefined };
      rpc_remove_league_member: { Args: { p_league_id: string; p_member_id: string }; Returns: undefined };
      rpc_rename_league_team: { Args: { p_league_id: string; p_team_name: string }; Returns: undefined };
      rpc_leave_league: { Args: { p_league_id: string }; Returns: undefined };
      rpc_delete_league: { Args: { p_league_id: string }; Returns: undefined };
      rpc_league_run_it_back: {
        Args: { p_league_id: string; p_consent: boolean; p_consent_version: string };
        Returns: string;
      };
      rpc_start_league_draft: { Args: { p_league_id: string }; Returns: undefined };
      rpc_league_pick: { Args: { p_league_id: string; p_item: string }; Returns: Json };
      rpc_league_set_queue: { Args: { p_league_id: string; p_items: string[] }; Returns: Json };
      rpc_league_set_autopilot: { Args: { p_league_id: string; p_on: boolean }; Returns: Json };
      rpc_league_pause_draft: { Args: { p_league_id: string; p_paused: boolean }; Returns: Json };
      rpc_league_force_pick: { Args: { p_league_id: string; p_member_id: string; p_pick: number }; Returns: Json };
      rpc_save_league_lineup: {
        Args: { p_league_id: string; p_week: number; p_goals: Json; p_starters: string[] };
        Returns: Json;
      };
      rpc_league_swap: { Args: { p_league_id: string; p_drop: string; p_add: string }; Returns: undefined };
      rpc_league_week_off: { Args: { p_league_id: string; p_on: boolean }; Returns: undefined };
      rpc_league_cheer: {
        Args: { p_league_id: string; p_to_member: string; p_phrase: string };
        Returns: undefined;
      };
      rpc_my_trophy_totals: {
        Args: Record<string, never>;
        Returns: { run_distance_m: number; steps_total: number; reactions_received: number }[];
      };
      rpc_running_summary: {
        Args: { p_start: string; p_end: string };
        Returns: {
          runs: number;
          distance_m: number;
          moving_seconds: number;
          longest_m: number;
          elevation_gain_m: number;
          hard_runs: number;
        }[];
      };
      rpc_update_run_details: {
        Args: {
          p_activity_id: string;
          p_name: string | null;
          p_note: string | null;
          p_effort: number | null;
          p_map_visibility?: 'private' | 'friends' | null;
          p_share_to_feed?: boolean | null;
        };
        Returns: undefined;
      };
      rpc_my_privacy_zones: {
        Args: Record<string, never>;
        Returns: { id: string; label: string | null; lat: number; lon: number; radius_m: number }[];
      };
      rpc_add_privacy_zone: {
        Args: { p_lat: number; p_lon: number; p_radius_m: number; p_label: string | null };
        Returns: string;
      };
      rpc_remove_privacy_zone: { Args: { p_id: string }; Returns: undefined };
      rpc_save_route: { Args: { p_activity_id: string; p_name: string }; Returns: string };
      rpc_saved_routes: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          name: string;
          distance_m: number;
          created_at: string;
          attempts: number;
          best_seconds: number | null;
          last_run_at: string | null;
          outline: string | null;
        }[];
      };
      rpc_saved_route: {
        Args: { p_id: string };
        Returns: { id: string; name: string; distance_m: number; polyline: string }[];
      };
      rpc_route_attempts: {
        Args: { p_id: string };
        Returns: {
          activity_id: string;
          performed_at: string;
          name: string | null;
          moving_seconds: number;
          distance_m: number;
        }[];
      };
      rpc_set_run_route: { Args: { p_activity_id: string; p_route_id: string | null }; Returns: undefined };
      rpc_crop_run: {
        Args: {
          p_activity_id: string;
          p_from: number;
          p_to: number;
          p_distance_m: number;
          p_moving_seconds: number;
          p_elapsed_seconds: number;
          p_elevation_gain_m: number | null;
          p_elevation_loss_m: number | null;
          p_calories: number | null;
          p_splits: Json;
          p_best_efforts: Json;
          p_steps: number | null;
        };
        Returns: undefined;
      };
      rpc_weekly_coverage: {
        Args: { week_start: string };
        Returns: { muscle_group: MG; set_count: number }[];
      };
      rpc_search_users: {
        Args: { q: string };
        Returns: { user_id: string; username: string; display_name: string | null }[];
      };
      rpc_friend_stats: {
        Args: { target: string; p_today?: string };
        Returns: {
          user_id: string;
          username: string;
          display_name: string | null;
          total_workouts: number;
          total_volume: number;
          total_reps: number;
          total_sets: number;
          total_seconds: number;
          workout_dates: string[];
          activity_seconds: number;
          activity_count: number;
          activity_kinds: number;
          friend_count: number;
          current_streak: number;
          best_streak: number;
          consistency_30: number;
          run_distance_m: number;
          steps_total: number | null;
          reactions_received: number;
          featured_trophies: string[];
          /** From migration 0036: the unit they log in. */
          unit?: string | null;
          /** From migration 0037: the sum of their best estimated maxes. */
          strength_score?: number | null;
        }[];
      };
      rpc_friend_leaderboard: {
        Args: { p_since?: string | null; p_today?: string };
        Returns: {
          user_id: string;
          username: string;
          display_name: string | null;
          unit: 'lb' | 'kg';
          is_me: boolean;
          total_volume: number;
          workout_seconds: number;
          activity_seconds: number;
          current_streak: number;
          consistency_30: number;
          run_distance_m: number;
          steps: number | null;
        }[];
      };
      are_friends: { Args: { a: string; b: string }; Returns: boolean };
      can_react_to: { Args: { p_type: string; p_id: string }; Returns: boolean };
      rpc_friend_feed: {
        Args: { p_limit?: number; p_before?: string | null };
        Returns: FeedRpcRow[];
      };
      rpc_friend_posts: {
        Args: { target: string; p_limit?: number; p_before?: string | null };
        Returns: FeedRpcRow[];
      };
      rpc_block_user: { Args: { target: string }; Returns: undefined };
      rpc_export_my_data: { Args: Record<string, never>; Returns: Json };
      rpc_delete_my_account: { Args: Record<string, never>; Returns: undefined };
      rpc_friend_prs: {
        Args: { target: string };
        Returns: {
          exercise_name: string;
          /** Null for a friend's bodyweight or assisted exercise, from migration 0037. */
          best_weight: number | null;
          best_reps: number;
          best_e1rm: number | null;
          /** From migration 0037: shown as BW, with reps only. */
          bodyweight?: boolean | null;
        }[];
      };
      rpc_save_workout_as_template: {
        Args: { p_workout_id: string; p_name: string };
        Returns: string;
      };
      rpc_start_workout_from_template: {
        Args: { p_template_id: string };
        Returns: string;
      };
      rpc_workout_summary: {
        Args: { p_workout_id: string };
        Returns: {
          exercise_id: string;
          exercise_name: string;
          working_sets: number;
          volume: number;
          best_weight: number;
          best_reps: number;
          best_e1rm: number;
          prev_best_weight: number | null;
          prev_best_e1rm: number | null;
          is_weight_pr: boolean;
          is_e1rm_pr: boolean;
        }[];
      };
      /** Migration 0063: each exercise's bests from workouts started before a time (imported ones up to another). */
      rpc_bests_before: {
        Args: { p_before: string; p_exercise_ids: string[]; p_imported_before?: string | null };
        Returns: { exercise_id: string; best_weight: number | null; best_e1rm: number | null }[];
      };
      /** Migration 0066: a check-in's answer and, when accepted, its goal, together. */
      rpc_answer_calorie_checkin: {
        Args: { p_checkin: Json; p_goal?: Json | null };
        Returns: undefined;
      };
      rpc_search_foods: {
        Args: { p_query: string; p_limit?: number };
        Returns: Database['public']['Tables']['foods']['Row'][];
      };
      import_usda_foods: {
        Args: { p_foods: Json };
        Returns: number;
      };
      /**
       * Migration 0062: one chunk of imported workouts (at most 50, 3000 sets),
       * in one transaction. Workouts already there count as duplicates.
       */
      rpc_import_workouts: {
        Args: {
          p_source: 'strong' | 'hevy' | 'rust_strength';
          p_unit: 'lb' | 'kg';
          p_workouts: Json;
        };
        Returns: { added: number; duplicates: number; sets_added: number }[];
      };
      rpc_save_meal: {
        Args: { p_id: string; p_name: string; p_items: Json };
        Returns: string;
      };
      rpc_save_recipe: {
        Args: { p_recipe: Json; p_items: Json };
        Returns: string;
      };
    };
    Enums: {
      muscle_group:
        | 'chest'
        | 'back'
        | 'shoulders'
        | 'biceps'
        | 'triceps'
        | 'quads'
        | 'hamstrings'
        | 'glutes'
        | 'calves'
        | 'core';
      weight_unit: 'lb' | 'kg';
      report_reason:
        | 'harassment'
        | 'impersonation'
        | 'inappropriate_name'
        | 'spam'
        | 'other'
        /** Migration 0055: filed by rpc_report_workout_photo. */
        | 'inappropriate_photo';
      activity_kind:
        | 'run'
        | 'walk'
        | 'hike'
        | 'cycle'
        | 'swim'
        | 'row'
        | 'stairmaster'
        | 'elliptical'
        | 'jump_rope'
        | 'basketball'
        | 'soccer'
        | 'tennis'
        | 'boxing'
        | 'climbing'
        | 'yoga'
        | 'pickleball'
        | 'volleyball'
        | 'baseball'
        | 'softball'
        | 'football'
        | 'hockey'
        | 'golf'
        | 'badminton'
        | 'table_tennis'
        | 'racquetball'
        | 'squash'
        | 'lacrosse'
        | 'rugby'
        | 'ultimate_frisbee'
        | 'wrestling'
        | 'martial_arts'
        | 'skiing'
        | 'snowboarding'
        | 'skating'
        | 'skateboarding'
        | 'surfing'
        | 'kayaking'
        | 'paddleboarding'
        | 'spin'
        | 'hiit'
        | 'crossfit'
        | 'pilates'
        | 'dance'
        | 'stretching'
        | 'other';
      exercise_load_type: 'weighted' | 'bodyweight' | 'assisted' | 'timed';
      equipment_kind:
        | 'barbell'
        | 'dumbbell'
        | 'machine'
        | 'cable'
        | 'bodyweight'
        | 'kettlebell'
        | 'bands';
      friend_status: 'pending' | 'accepted';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

// --- Convenience aliases used throughout the app ---------------------------

/** Migration 0065: the kinds of body measurement (src/domain/bodyMeasurements.ts). */
export type BodyMeasurementKind =
  | 'waist'
  | 'chest'
  | 'hips'
  | 'arm_left'
  | 'arm_right'
  | 'thigh_left'
  | 'thigh_right'
  | 'calf'
  | 'neck'
  | 'shoulders'
  | 'body_fat';

export type MuscleGroup = Database['public']['Enums']['muscle_group'];
export type WeightUnit = Database['public']['Enums']['weight_unit'];
export type EquipmentKind = Database['public']['Enums']['equipment_kind'];
export type FriendStatus = Database['public']['Enums']['friend_status'];

export type Profile = Database['public']['Tables']['profiles']['Row'];
export type Gym = Database['public']['Tables']['gyms']['Row'];
export type Machine = Database['public']['Tables']['machines']['Row'];
export type Exercise = Database['public']['Tables']['exercises']['Row'];
export type Workout = Database['public']['Tables']['workouts']['Row'];
export type SetRow = Database['public']['Tables']['sets']['Row'];
export type PlannedSession = Database['public']['Tables']['planned_sessions']['Row'];
export type WorkoutTemplate = Database['public']['Tables']['workout_templates']['Row'];
export type TemplateExercise = Database['public']['Tables']['template_exercises']['Row'];
export type WorkoutExercise = Database['public']['Tables']['workout_exercises']['Row'];
export type UserProgramRow = Database['public']['Tables']['user_programs']['Row'];
export type ActivityRow = Database['public']['Tables']['activities']['Row'];
export type RestDay = Database['public']['Tables']['rest_days']['Row'];
export type Friendship = Database['public']['Tables']['friendships']['Row'];
export type ProfileBadge = Database['public']['Tables']['profile_badges']['Row'];
export type FeedReaction = Database['public']['Tables']['feed_reactions']['Row'];

export type ExercisePrRow = Database['public']['Views']['v_exercise_prs']['Row'];
export type AllTimeTotalsRow = Database['public']['Views']['v_all_time_totals']['Row'];

export type FoodRow = Database['public']['Tables']['foods']['Row'];
export type FoodPortionRow = Database['public']['Tables']['food_portions']['Row'];
export type DiaryEntryRow = Database['public']['Tables']['diary_entries']['Row'];
export type DiaryEntryInsert = Database['public']['Tables']['diary_entries']['Insert'];
export type DiaryDayRow = Database['public']['Tables']['diary_days']['Row'];
export type WaterLogRow = Database['public']['Tables']['water_logs']['Row'];
export type BodyWeightRow = Database['public']['Tables']['body_weights']['Row'];
export type BodyMeasurementRow = Database['public']['Tables']['body_measurements']['Row'];
export type ProgressPhotoRow = Database['public']['Tables']['progress_photos']['Row'];
export type NutritionGoalRow = Database['public']['Tables']['nutrition_goals']['Row'];
export type NutritionSettingsRow = Database['public']['Tables']['nutrition_settings']['Row'];
export type CalorieCheckinRow = Database['public']['Tables']['calorie_checkins']['Row'];
export type CalorieCheckinInsert = Database['public']['Tables']['calorie_checkins']['Insert'];
export type SavedMealRow = Database['public']['Tables']['saved_meals']['Row'];
export type SavedMealItemRow = Database['public']['Tables']['saved_meal_items']['Row'];
export type RecipeItemRow = Database['public']['Tables']['recipe_items']['Row'];
