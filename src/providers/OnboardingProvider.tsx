import { createContext, useContext, type ReactNode } from 'react';

import { OnboardingFlow } from '@/components/OnboardingFlow';
import { useOnboarding, type OnboardingState } from '@/data/onboarding';

const OnboardingContext = createContext<OnboardingState | null>(null);

/**
 * Owns first run (the questions, the plan page and the welcome cards) and the
 * state behind it.
 *
 * A context rather than a bare hook, because two screens need the same
 * instance: this provider decides whether to show first run on first sign-in,
 * and the Profile screen has rows that put the cards or the questions back.
 */
export function OnboardingProvider({ children }: { children: ReactNode }) {
  const state = useOnboarding();

  return (
    <OnboardingContext.Provider value={state}>
      {children}
      <OnboardingFlow visible={state.show} mode={state.mode} onDone={state.dismiss} />
    </OnboardingContext.Provider>
  );
}

/** Null outside the provider, so screens can degrade rather than crash. */
export function useOnboardingControls(): OnboardingState | null {
  return useContext(OnboardingContext);
}
