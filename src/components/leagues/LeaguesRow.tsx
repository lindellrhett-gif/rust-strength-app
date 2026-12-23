import { useRouter } from 'expo-router';

import { useRefetchOnFocus } from './leagueScreen';
import { SettingRow } from '@/components/SettingRow';
import { useMyLeagues } from '@/data/leagues';
import { leaguesNeedingYou } from '@/domain/leagues/status';
import { qk } from '@/lib/queryClient';

/**
 * The way into your leagues while the Friends tab is hidden, on the Profile
 * tab. Only for someone who has a league or an invite: hiding the tab is for
 * people who don't want the rest.
 */
export function LeaguesRow() {
  const router = useRouter();
  const my = useMyLeagues().data;
  useRefetchOnFocus(qk.leagues, true);
  if (!my || my.leagues.length + my.invites.length === 0) return null;
  const waiting = leaguesNeedingYou(my);
  return (
    <SettingRow
      label="Leagues"
      value={waiting > 0 ? `${waiting} waiting for you` : undefined}
      onPress={() => router.push('/leagues')}
    />
  );
}
