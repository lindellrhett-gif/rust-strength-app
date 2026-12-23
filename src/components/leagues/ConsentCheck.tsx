import { Checkbox } from '@/components/Checkbox';

/**
 * What joining a league means for privacy, asked on its own because the people
 * in a league don't have to be friends with each other. Change the words and
 * LEAGUE_CONSENT_VERSION (src/domain/leagues/types.ts) goes up with them, since
 * the server keeps which version each person agreed to.
 */
export const LEAGUE_CONSENT_TEXT =
  "Everyone in this league can see my username, team name, drafted exercises, which goals I pick, how close I get to them, and my points, even if we aren't friends. They never see my weights, distances or steps. I can leave any time.";

/** Starts unticked wherever it's used: agreeing has to be something the person does. */
export function ConsentCheck({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return <Checkbox checked={checked} onToggle={onToggle} label={LEAGUE_CONSENT_TEXT} />;
}
