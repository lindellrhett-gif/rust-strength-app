import { Checkbox } from '@/components/Checkbox';

/**
 * What joining a league means for privacy, asked on its own because the people
 * in a league don't have to be friends with each other. Change the words and
 * LEAGUE_CONSENT_VERSION (src/domain/leagues/types.ts) goes up with them, since
 * the server keeps which version each person agreed to.
 */
export const LEAGUE_CONSENT_TEXT =
  "Anyone with an invite or the code can see my username and team name. People in the league, even if we aren't friends, also see the exercises I draft, which goals I pick and how hard I set them, how close I get, whether I set a record, my points and results, my week off and the cheers I send. They never see my weights, distances or steps. I can leave any time.";

/** Starts unticked wherever it's used: agreeing has to be something the person does. */
export function ConsentCheck({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return <Checkbox checked={checked} onToggle={onToggle} label={LEAGUE_CONSENT_TEXT} />;
}
