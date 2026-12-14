import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ProUpsell } from '@/components/ProUpsell';
import { useTurnOnCoach } from '@/data/coach';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** The small "AI" tag on everything the coach writes. */
export function AiTag() {
  return (
    <View style={styles.tag} accessible accessibilityLabel="Written by AI">
      <Text style={styles.tagText}>AI</Text>
    </View>
  );
}

/** A card the coach wrote: a title with the AI tag, the text, an optional link. */
export function CoachCard({
  title,
  children,
  linkLabel,
  onLink,
  footer,
}: {
  title: string;
  children: ReactNode;
  linkLabel?: string;
  onLink?: () => void;
  /** Under the link: the Report link, for a note or check-in. */
  footer?: ReactNode;
}) {
  return (
    <View style={styles.coachCard}>
      <View style={styles.cardHead}>
        <Text style={text.heading}>{title}</Text>
        <AiTag />
      </View>
      {children}
      {linkLabel && onLink ? (
        <Pressable onPress={onLink} accessibilityRole="button" hitSlop={8} style={styles.link}>
          <Text style={styles.linkText}>{linkLabel}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.primary} />
        </Pressable>
      ) : null}
      {footer}
    </View>
  );
}

/** "Your coach is thinking…" inside a card or the chat. */
export function CoachThinking({ label = 'Your coach is thinking…' }: { label?: string }) {
  return (
    <View style={styles.thinking}>
      <ActivityIndicator color={colors.textMuted} />
      <Text style={text.caption}>{label}</Text>
    </View>
  );
}

/**
 * "Need to talk to someone now?": crisis contacts, always on the coach's
 * screens whatever state it's in (no Pro, not turned on, out of messages,
 * offline), since they're on the phone (app/crisis-support.tsx).
 */
export function CrisisLink() {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push('/crisis-support')}
      accessibilityRole="link"
      accessibilityLabel="Need to talk to someone now? Crisis contacts"
      hitSlop={8}
      style={styles.crisisLink}
    >
      <Ionicons name="heart-outline" size={14} color={colors.textMuted} />
      <Text style={styles.crisisText}>Need to talk to someone now?</Text>
    </Pressable>
  );
}

/**
 * What someone without Pro sees: a faded sample answer and the Pro page. If
 * the coach is still on from before (Pro ended), the way to turn it off and
 * delete its history stays here too, through Privacy & legal.
 */
export function CoachLocked({ consented = false }: { consented?: boolean }) {
  const router = useRouter();
  return (
    <ScrollView contentContainerStyle={styles.lockedContent}>
      <Text style={text.title}>Coach</Text>
      <View style={styles.sample} accessible accessibilityLabel="A sample coach conversation">
        <View style={styles.sampleMine}>
          <Text style={styles.sampleText}>Why is my bench stuck?</Text>
        </View>
        <View style={styles.sampleCoach}>
          <Text style={styles.sampleText}>
            Your best bench estimate has sat at 225 lb for 3 weeks. Chest dropped to 6 sets a week, and most top sets
            were RPE 9 to 10…
          </Text>
        </View>
      </View>
      <Text style={text.bodyMuted}>
        Ask about your own training and get answers from your real workouts, runs and food, plus a note after every
        session and a check-in each week. The coach is part of Rust Strength Pro.
      </Text>
      <ProUpsell first="coach" />
      {consented ? (
        <Pressable onPress={() => router.push('/legal/privacy-center')} accessibilityRole="link" hitSlop={8}>
          <Text style={styles.linkText}>Turn off the coach or delete its history</Text>
        </Pressable>
      ) : null}
      <CrisisLink />
    </ScrollView>
  );
}

/**
 * Before the coach reads anything: what it reads, who runs the AI, and the
 * age question. Nothing is sent until "Turn on coach".
 */
export function CoachConsent({ onTurnedOn }: { onTurnedOn?: () => void } = {}) {
  const router = useRouter();
  const { turnOn, isPending } = useTurnOnCoach();
  const [adult, setAdult] = useState<boolean | null>(null);

  const accept = () => {
    if (adult == null) return;
    turnOn(adult, {
      onSuccess: onTurnedOn,
      onError: (e) => Alert.alert('Couldn’t turn on the coach', e.message || 'Check your connection and try again.'),
    });
  };

  return (
    <ScrollView contentContainerStyle={styles.lockedContent}>
      <Ionicons name="chatbubble-ellipses-outline" size={32} color={colors.primary} />
      <Text style={text.title}>Meet your coach</Text>
      <Text style={text.bodyMuted}>
        It answers from your own training, so its advice fits what you’ve actually done.
      </Text>

      <Card title="What it reads">
        <Row icon="barbell-outline" label="Your workouts and sets, last 8 weeks" />
        <Row icon="trophy-outline" label="Your best lift ever on each exercise, and its date" />
        <Row icon="walk-outline" label="Your runs and other activities, last 8 weeks" />
        <Row icon="nutrition-outline" label="Your food diary averages and weigh-ins" />
        <Row icon="flag-outline" label="Your goal, why it matters, experience and training days, if you set them" />
        <Text style={text.caption}>
          Names you give workouts, exercises and activities go as you typed them. Never your email, your friends’
          data or your {Platform.OS === 'ios' ? 'Apple Health steps' : 'steps'}.
        </Text>
      </Card>

      <Text style={text.caption}>
        To answer you, this summary and your messages are sent to Anthropic, the company that runs the AI. Your coach
        history is saved to your account; you can delete it or turn the coach off at any time. The AI can be wrong,
        and it isn’t medical advice.
      </Text>

      <View style={styles.ageBlock}>
        <Text style={text.label}>ARE YOU 18 OR OLDER?</Text>
        <View style={styles.ageRow}>
          <AgeChoice label="Yes" selected={adult === true} onPress={() => setAdult(true)} />
          <AgeChoice label="No, I’m under 18" selected={adult === false} onPress={() => setAdult(false)} />
        </View>
        {adult === false ? (
          <Text style={text.caption}>
            The coach will help with training, technique and eating well, but won’t set weight-loss or calorie-cutting
            goals. AI chatbots may not be right for everyone under 18. A parent or guardian can help you decide.
          </Text>
        ) : null}
      </View>

      <Button
        label="Turn on coach"
        size="lg"
        onPress={accept}
        disabled={adult == null}
        loading={isPending}
        // A label, not undefined, once answered: Android's TalkBack keeps the
        // old label when it's removed, and would still say to answer first.
        accessibilityLabel={adult == null ? 'Turn on coach. Answer the age question first.' : 'Turn on coach'}
      />
      <Button label="Not now" variant="secondary" onPress={() => router.back()} />
      <CrisisLink />
    </ScrollView>
  );
}

function Row({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={18} color={colors.textMuted} />
      <Text style={text.body}>{label}</Text>
    </View>
  );
}

function AgeChoice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={[styles.ageChoice, selected && styles.ageChoiceOn]}
    >
      <Text style={[text.body, selected && styles.ageChoiceTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tag: {
    backgroundColor: colors.posterLift,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  tagText: { color: colors.posterLiftInk, fontSize: 12, fontWeight: '700' },
  coachCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.primaryPressed,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: spacing.xs },
  linkText: { color: colors.primary, fontSize: 15, fontWeight: '600' },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  crisisLink: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  crisisText: { color: colors.textMuted, fontSize: 13, textDecorationLine: 'underline' },
  lockedContent: { padding: spacing.lg, gap: spacing.lg },
  sample: { gap: spacing.sm, opacity: 0.5 },
  sampleMine: {
    alignSelf: 'flex-end',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  sampleCoach: { backgroundColor: colors.posterLift, borderRadius: radius.md, padding: spacing.md },
  sampleText: { color: colors.posterTitle, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ageBlock: { gap: spacing.sm },
  ageRow: { flexDirection: 'row', gap: spacing.sm },
  ageChoice: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  ageChoiceOn: { borderColor: colors.primary, backgroundColor: colors.posterLift },
  ageChoiceTextOn: { color: colors.posterLiftInk, fontWeight: '600' },
});
