import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';

import { ReportUserModal } from '@/components/ReportUserModal';
import { useBlockUser, useReportUser } from '@/data/privacy';
import { qk } from '@/lib/queryClient';

export interface Person {
  userId: string;
  username: string;
}

/**
 * Reports someone from a league, or from the invite to one. Mounted for one
 * report at a time. Blocking is offered here too: someone in
 * the league who isn't a friend has no profile to block them from.
 */
export function ReportMember({
  who,
  onBlocked,
  onDone,
}: {
  who: Person;
  /** When there's nothing left to stay for: an invite from someone you've blocked goes with them. */
  onBlocked?: () => void;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const report = useReportUser();
  const block = useBlockUser();
  const [open, setOpen] = useState(true);
  const failed = (title: string) => (e: unknown) =>
    Alert.alert(title, e instanceof Error && e.message ? e.message : 'Please try again.');

  const blockThem = () =>
    block.mutate(who.userId, {
      onSuccess: () => {
        // Their name goes from every league you share, and their invites from the list.
        void client.invalidateQueries({ queryKey: qk.leagues });
        onBlocked?.();
      },
      onError: failed('Could not block'),
      onSettled: onDone,
    });

  return (
    <ReportUserModal
      visible={open}
      username={who.username}
      busy={report.isPending}
      onClose={onDone}
      onSubmit={(reason, details) =>
        report.mutate(
          { reportedId: who.userId, reason, details },
          {
            onSuccess: () => {
              setOpen(false);
              Alert.alert(
                'Report sent',
                `We review every report. You can also block @${who.username}. Any friendship ends, and you won’t see each other’s names or cheers in this league.`,
                [
                  { text: 'Block', style: 'destructive', onPress: blockThem },
                  { text: 'Done', style: 'cancel', onPress: onDone },
                ],
                { cancelable: true, onDismiss: onDone },
              );
            },
            onError: failed('Could not report'),
          },
        )
      }
    />
  );
}
