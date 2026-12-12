import { DarkTheme, type Theme } from 'expo-router';

import { colors } from './colors';

/**
 * The navigation theme, built from the app's own dark palette.
 *
 * Without it the navigator falls back to its light theme, and on iOS 26 and
 * later the native stack then asks for light-style header buttons: the back
 * button and the buttons at the top right come out as pale grey pills on the
 * dark screens. `dark: true` is what makes them dark.
 */
export const navigationTheme: Theme = {
  ...DarkTheme,
  dark: true,
  colors: {
    ...DarkTheme.colors,
    primary: colors.primary,
    background: colors.background,
    card: colors.background,
    text: colors.text,
    border: colors.border,
    notification: colors.danger,
  },
};
