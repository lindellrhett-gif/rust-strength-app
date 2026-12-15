import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { EmptyState, LoadingView } from '@/components';
import { RecapShareCard } from '@/components/share/RecapShareCard';
import { SharePreview } from '@/components/share/SharePreview';
import { useMonthlyRecap } from '@/data/monthlyRecap';
import { useProfile } from '@/data/profile';
import { isMonthKey, monthName } from '@/domain/monthlyRecap';
import { buildRecapCard } from '@/domain/shareCard';

/** The shareable card for one month's recap (app/recap.tsx). */
export default function ShareRecap() {
  const { month: param } = useLocalSearchParams<{ month: string }>();
  const month = isMonthKey(param) ? param : null;
  if (!month) return <EmptyState title="Recap not found" />;
  return <ShareRecapMonth month={month} />;
}

function ShareRecapMonth({ month }: { month: string }) {
  const { recap, change, isLoading } = useMonthlyRecap(month);
  const profile = useProfile();
  const unit = profile.data?.unit ?? 'lb';

  // Records take room; two fit beside the best lift and the body figure.
  const card = useMemo(
    () => (recap && !recap.empty ? buildRecapCard({ recap, change, unit, maxRecords: 2 }) : null),
    [recap, change, unit],
  );

  if (isLoading) return <LoadingView label="Loading your month…" />;
  // Failed, or waiting for a signal with nothing saved on the phone.
  if (!recap) return <EmptyState title="Couldn’t load your month" message="Check your connection and try again." />;
  if (!card) return <EmptyState title={`Nothing logged in ${monthName(month)}`} />;

  return <SharePreview renderCard={(ref) => <RecapShareCard card={card} ref={ref} />} />;
}
