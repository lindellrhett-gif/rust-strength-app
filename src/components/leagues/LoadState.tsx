import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { useLeagueNav } from './leagueScreen';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { SkeletonBlock, SkeletonPulse } from '@/components/Skeleton';
import { leagueError, type useLeague } from '@/data/leagues';
import { refused } from '@/domain/leagues/refusal';
import { spacing, text } from '@/theme/typography';

/** Cards where the league's own will be. */
export function LeagueSkeleton({ label = 'Loading your league' }: { label?: string }) {
  return (
    <SkeletonPulse label={label} style={styles.stack}>
      {[0, 1, 2].map((n) => (
        <Card key={n}>
          <SkeletonBlock width="55%" height={18} />
          <SkeletonBlock width="80%" />
          <SkeletonBlock width="40%" />
        </Card>
      ))}
    </SkeletonPulse>
  );
}

/** Nothing saved to show and the server couldn't be reached. */
export function LoadProblem({
  title,
  message,
  retrying,
  onRetry,
}: {
  title: string;
  message: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <View style={styles.problem}>
      <Text style={text.heading}>{title}</Text>
      <Text style={text.bodyMuted}>{message}</Text>
      <Button label={retrying ? 'Trying…' : 'Try again'} variant="secondary" onPress={onRetry} disabled={retrying} />
    </View>
  );
}

/**
 * The server said no: you've left or been removed, or the league is gone.
 * Trying again won't change that, so this says why and leads out instead.
 */
export function LeagueRefused({
  title,
  error,
  leagueId,
}: {
  title: string;
  error: unknown;
  /** When only this part was refused, and the league itself can still be opened. */
  leagueId?: string;
}) {
  const router = useRouter();
  const { leave, home } = useLeagueNav();
  return (
    <View style={styles.problem}>
      <Text style={text.heading}>{title}</Text>
      <Text style={text.bodyMuted}>{leagueError(error)}</Text>
      {leagueId ? (
        <Button
          label="Back to the league"
          variant="secondary"
          onPress={() => router.dismissTo({ pathname: '/leagues/[id]', params: { id: leagueId } })}
        />
      ) : (
        <Button label={`Back to ${home}`} variant="secondary" onPress={leave} />
      )}
    </View>
  );
}

/** In place of a league with nothing to show: it's on its way, refused, or out of reach. */
export function NoLeague({ league }: { league: ReturnType<typeof useLeague> }) {
  if (refused(league.error)) return <LeagueRefused title="Couldn't open this league" error={league.error} />;
  if (league.isFetching) return <LeagueSkeleton />;
  // You've just left it, and the screen is on its way out.
  if (league.data === null && !league.isError && league.fetchStatus !== 'paused') return null;
  return (
    <LoadProblem
      title="Couldn't open this league"
      message={leagueError(league.error)}
      retrying={league.isFetching}
      onRetry={() => void league.refetch()}
    />
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  problem: { gap: spacing.md },
});
