# Releasing 1.5.0

Rhett chose (December 15, 2026) to ship one 1.5.0 instead of a 1.4.1 and then a 1.5: the
set-logging fixes (PR 41), the starting questions and first week (PR 40, PR 42), reminders and
Getting started (PR 43) and the coach seeing the workout in progress (PR 44) are all on
feature/ai-coach. Every step marked **(Rhett's OK)** is public or touches production and waits for
him.

## Order

1. Release 1.4.0 first (Play: approved, waiting in Publishing overview; iOS: build 51, manual
   release). 1.5.0 can't go to review while 1.4.0 is pending on iOS.
2. **(Rhett's OK)** Deploy the `coach` function from feature/ai-coach. It brings the in-progress
   workout (chat only) and stamps `coach_usage.delivered_at` (a no-op until step 3). Safe for 1.4.0
   phones.
3. **(Rhett's OK)** Apply `supabase/migrations/0061_coach_free_note.sql` (ONBOARDING_1.5.md, step 3).
   Older apps never ask for a free note, so it can go before 1.5.0 is approved.
4. Build 1.5.0 on the Mac (EAS cloud limit; `eas build --local` or `scripts/ios-release.sh`), iOS
   to TestFlight and the Android .aab, and test on a phone (ONBOARDING_1.5.md, "Test on a phone",
   plus a reminder, the streak reminder, and asking the coach mid-workout about the last set).
5. **(Rhett's OK)** Publish legal 1.9.2 on bluestemsoftware.com (`SITE_DIR=... npm run legal`).
   It describes the free note and the reminders, so it goes live with or just before 1.5.0.
   Build it from a commit before legal 1.9.3 (the import, export and recap text for app 1.6),
   or the pages will describe features 1.5.0 doesn't have.
6. **(Rhett's OK)** Submit both stores with the notes below; Rhett releases.

## What's New in 1.5.0 (App Store, en-US)

```
New in 1.5:

- Tell the app what you're training for and it builds your first week: starter workouts and a plan for the next seven days.
- Try the AI coach free: get one coach note on a workout without Pro.
- Workout and streak reminders, on the days and time you pick.
- Ask the coach in the middle of a workout: it sees the sets you've just done.
- Faster logging: RPE carries over, tap a set to fix it, recent exercises at the top, and Start loads today's planned workout.
- Updated Privacy Policy and fixes.
```

## What's New in 1.5.0 (App Store, es-MX)

The es-MX localization added with 1.4.0 needs its own (the app itself is in English).

```
Novedades en 1.5:

- Dile a la app para qué entrenas y arma tu primera semana: rutinas iniciales y un plan para los próximos siete días.
- Prueba el coach IA gratis: una nota del coach sobre un entrenamiento, sin Pro.
- Recordatorios de entrenamiento y de racha, los días y a la hora que elijas.
- Pregúntale al coach a mitad del entrenamiento: ve las series que acabas de hacer.
- Registro más rápido: el RPE se repite, toca una serie para corregirla, ejercicios recientes arriba, e Iniciar carga el entrenamiento planeado de hoy.
- Política de privacidad actualizada y correcciones.
```

## Release notes (Play, en-US, 500 max)

```
Tell the app what you're training for and it builds your first week of workouts.
Try the AI coach free with one workout note, no Pro needed. Ask it mid-workout and it sees your sets so far.
Workout and streak reminders on the days and time you pick.
Faster logging: RPE carries over, tap a set to fix it, recent exercises first, and Start loads today's plan.
Updated Privacy Policy and fixes.
```
