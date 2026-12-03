/**
 * Crisis support in the app, for the coach (app/crisis-support.tsx). The
 * spotting of a message about self-harm and the crisis note are shared with
 * the server (supabase/functions/_shared/crisis.ts), so the phone and the
 * coach function agree on both, and the app can show the contacts itself
 * when such a message can't reach the server.
 */
import type Ionicons from '@expo/vector-icons/Ionicons';

export {
  CRISIS_NOTE,
  hasCrisisContacts,
  mentionsSelfHarm,
} from '../../supabase/functions/_shared/crisis';

export interface CrisisContact {
  label: string;
  where: string;
  url: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** Said when the device can't open the link: the number to use instead. */
  fallback: string;
}

/** The same contacts as CRISIS_NOTE and the coach's instructions. */
export const CRISIS_CONTACTS: readonly CrisisContact[] = [
  {
    label: 'Call 988',
    where: 'Suicide and Crisis Lifeline, US and Canada',
    url: 'tel:988',
    icon: 'call-outline',
    fallback: 'Call or text 988 from a phone.',
  },
  {
    label: 'Text 988',
    where: 'Suicide and Crisis Lifeline, US and Canada',
    url: 'sms:988',
    icon: 'chatbubble-outline',
    fallback: 'Call or text 988 from a phone.',
  },
  {
    label: 'Call Samaritans on 116 123',
    where: 'UK and Ireland, free, day or night',
    url: 'tel:116123',
    icon: 'call-outline',
    fallback: 'Call 116 123 from a phone.',
  },
];
