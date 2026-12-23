import { useEffect, useState } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';

import { useServerTime, useTimeUp } from '../leagueScreen';
import { clockText, deadlineMsLeft } from '@/domain/leagues/draft';
import { pickByText } from '@/domain/leagues/status';

/** Twice a second, so the number on screen is never a whole second behind. */
const TICK_MS = 500;

/**
 * The pick clock while everyone drafts together. It keeps its own time, so a
 * second passing redraws these few characters and not the list of 400
 * exercises under them.
 */
export function DraftClock({
  deadline,
  serverNow,
  fetchedAt,
  onTimeUp,
  style,
}: {
  deadline: string;
  serverNow: string;
  /** When the phone got `serverNow`, by its own clock. */
  fetchedAt: number;
  /** Once per deadline, when it passes. */
  onTimeUp?: () => void;
  style?: StyleProp<TextStyle>;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  // `now` can be up to a tick older than an answer that has just arrived.
  const left = deadlineMsLeft(deadline, serverNow, fetchedAt, Math.max(now, fetchedAt));
  const up = left != null && left <= 0;
  useTimeUp(!!up, deadline, onTimeUp);

  if (left == null) return null;
  const shown = clockText(left);
  return (
    <Text
      style={[{ fontVariant: ['tabular-nums'] }, style]}
      accessibilityRole="timer"
      accessibilityLabel={up ? shown : `${shown} left`}
    >
      {shown}
    </Text>
  );
}

/** The slow clock: the time it runs out and not a countdown, since it stops overnight. */
export function PickBy({
  deadline,
  serverNow,
  fetchedAt,
  mine,
  onTimeUp,
  style,
}: {
  deadline: string;
  serverNow: string;
  /** When the phone got `serverNow`, by its own clock. */
  fetchedAt: number;
  /** It's your pick, and not someone else's. */
  mine: boolean;
  /** Once per deadline, when it passes. */
  onTimeUp?: () => void;
  style?: StyleProp<TextStyle>;
}) {
  const now = useServerTime(serverNow, fetchedAt, deadline);
  useTimeUp(now >= new Date(deadline).getTime(), deadline, onTimeUp);
  return <Text style={style}>{pickByText(deadline, new Date(now), mine)}</Text>;
}
