# In-App Events — Rust Strength

In-App Events show in App Store search, on the product page and sometimes on
the Today tab. They are free and can be live for up to 31 days, and published
up to 14 days before they start. Make them in App Store Connect: the app →
**In-App Events** → **+**. Each needs App Review, so submit it at least a
week before it should appear.

Apple only approves events that are something you can actually do in the app
at that time. Rust Strength already counts sessions, streaks and 30-day
consistency on the Today tab, so the challenge below uses those. It would be
stronger with a January card on Today that counts down the 12 sessions; that
is a small app change if you want it before submitting.

The claims rule in `APP_STORE_LISTING.md` applies here too: describe what you
do in the app, never results (no "get stronger", "lose weight").

---

## 1. New Year Strength Challenge (January 2027)

| Field | Value | Limit |
|---|---|---|
| Reference name (only you see it) | `2027-01 New Year challenge` | 64 |
| Event name | `New Year Strength Challenge` | 27 / 30 |
| Short description | `Train 12 times in January and build a streak` | 44 / 50 |
| Long description | `Log 12 workouts or runs in January. Rust Strength suggests your weights after each set and tracks your streak as you go.` | 120 / 120 |
| Event badge | **Challenge** | |
| Event purpose | **Attract new users** (and **Bring back lapsed users** as the second) | |
| Priority | **Normal** (High only if nothing else is planned) | |
| Event start | January 1, 2027, 12:00 a.m. in each country | |
| Event end | January 31, 2027, 11:59 p.m. | |
| Publish start | December 18, 2026 (14 days early, so it's visible before New Year) | |
| Countries | The same as the app: United States, Canada, Australia, New Zealand | |
| Deep link (optional) | `ruststrength://` opens the Today tab, where streak and consistency are | |

### Images

- **Event card** (search, Today tab): 1920 × 1080 (16:9), JPG or PNG, no
  text in the bottom third (Apple puts the name and short description there).
  A dark Rust Strength background, a barbell or plate graphic, and "12 in
  January" large in the upper half works well with the app's look.
- **Event details page**: 1080 × 1920 (9:16). Either a still in the same style
  or a 15–30 second screen recording of logging a set and seeing the next
  weight suggestion, then the streak on Today.
- Keep everything inside Apple's safe area (shown in App Store Connect when you
  upload) and leave out prices and "free" claims.

### Before submitting

1. Check the event card and details page in App Store Connect's preview.
2. Make sure 1.2.2 (or whatever is live then) still shows streak and
   consistency on Today, since the event description relies on them.
3. Post about it on the same day it goes live (Buffer), with the App Store link
   tagged `?ct=newyear2027`, so App Store Connect → Analytics shows how many
   downloads it brought.

---

## Ideas for later events

- **Summer 5K** (June): record a 5 km run in June; Rust Strength already
  records GPS runs, splits and best efforts.
- **Personal Record Month** (March or September): set a new personal record
  in any lift; the workout summary already marks records.
- **Food diary week** (with Pro): log every meal for 7 days; use the
  **New Season** or **Special Event** badge and say that the food diary is
  part of Rust Strength Pro.
