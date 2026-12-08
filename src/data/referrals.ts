import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { ReferralStatus } from '@/domain/referrals';
import { subscriptionsOn } from '@/lib/purchases';
import { qk } from '@/lib/queryClient';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

/**
 * Your invite-a-friend progress (migration 0056): counts only. Asked only
 * where Pro is sold, since the rewards are Pro months.
 */
export function useMyReferrals() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: qk.referrals,
    enabled: subscriptionsOn && !!userId,
    queryFn: async (): Promise<ReferralStatus> => {
      const { data, error } = await supabase.rpc('rpc_my_referrals');
      if (error) throw error;
      return data as unknown as ReferralStatus;
    },
  });
}

/** Names who invited you; the server also sends them a friend request. */
export function useSetReferrer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (username: string): Promise<string> => {
      const { data, error } = await supabase.rpc('rpc_set_referrer', { p_username: username });
      if (error) throw error;
      return String(data);
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: qk.referrals });
      void client.invalidateQueries({ queryKey: qk.friendships });
    },
  });
}
