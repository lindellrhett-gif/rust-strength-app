import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CRISIS_CONTACTS, type CrisisContact } from '@/domain/crisis';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * Crisis contacts, from the coach (its "Need help now?" link, and any message
 * about self-harm that couldn't be answered). Everything here is on the
 * phone: it opens with no signal, signed out, with no Pro and with no coach
 * messages left, and it never waits on the server. Outside the consent gate
 * in app/_layout.tsx for the same reason.
 */
export default function CrisisSupportScreen() {
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: 'Get help now' }} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={text.title}>If you’re thinking about hurting yourself</Text>
        <Text style={text.body}>
          Please reach out to someone now. You deserve support, and talking to someone can help.
        </Text>

        {CRISIS_CONTACTS.map((c) => (
          <ContactRow key={c.url} contact={c} />
        ))}

        <View style={styles.note}>
          <Text style={text.body}>
            Anywhere else, contact a local crisis line. If you might act on it now, call your local emergency number.
          </Text>
        </View>
        <Text style={text.caption}>
          The coach is an AI, not a person or a counsellor, and nobody watches the chat live. It can’t send help.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function ContactRow({ contact }: { contact: CrisisContact }) {
  const open = () =>
    Linking.openURL(contact.url).catch(() =>
      // An iPad or a phone with no SIM can't call or text from here.
      Alert.alert(contact.label, `This device can’t do that. ${contact.fallback}`),
    );
  return (
    <Pressable
      onPress={() => void open()}
      accessibilityRole="button"
      accessibilityLabel={`${contact.label}, ${contact.where}`}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <Ionicons name={contact.icon} size={22} color={colors.primary} />
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{contact.label}</Text>
        <Text style={text.caption}>{contact.where}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowPressed: { opacity: 0.7 },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { color: colors.text, fontSize: 17, fontWeight: '700' },
  note: { paddingVertical: spacing.sm },
});
