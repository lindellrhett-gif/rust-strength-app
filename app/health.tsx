import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Card, Screen } from '@/components';
import { syncHealthAfterChange } from '@/data/healthSync';
import { useAccess } from '@/data/subscription';
import { hasFeature } from '@/domain/entitlements';
import { changeHealthSetting } from '@/domain/healthSync';
import {
  HEALTH_CONNECT_PLAY_URL,
  healthAccess,
  healthStatus,
  healthStoreName,
  openHealthSettings,
  requestHealth,
  type HealthParts,
  type HealthStatus,
} from '@/lib/health';
import { saveHealthSettings, useHealthSettings } from '@/lib/healthSettings';
import { useAppActive } from '@/lib/useAppActive';
import { useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

type Key = 'writeSessions' | 'readWeight' | 'readSteps';

/**
 * Profile > Apple Health (iPhone) or Health Connect (Android): the opt-in
 * switches for src/data/healthSync.ts. Everything starts off. A switch asks
 * the phone for just what it needs when it's turned on.
 */
export default function HealthScreen() {
  const { userId } = useAuth();
  const settings = useHealthSettings(userId);
  const name = healthStoreName();
  const active = useAppActive();
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [access, setAccess] = useState<HealthParts | null>(null);
  const [busy, setBusy] = useState(false);
  // Weigh-ins go into the food diary, which needs Pro once subscriptions are on.
  const diary = hasFeature('nutrition', useAccess());

  // Read again on coming back, as permissions may have changed in Health's own settings.
  useEffect(() => {
    if (!active) return;
    let live = true;
    void (async () => {
      const s = await healthStatus();
      const a = s === 'available' ? await healthAccess() : null;
      if (!live) return;
      setStatus(s);
      setAccess(a);
    })();
    return () => {
      live = false;
    };
  }, [active]);

  const store = name ?? (Platform.OS === 'ios' ? 'Apple Health' : 'Health Connect');

  const toggle = async (key: Key, on: boolean) => {
    if (!userId || !settings || busy) return;
    if (!on) {
      saveHealthSettings(userId, changeHealthSetting(settings, key, false, Date.now()));
      return;
    }
    if (status === 'needs-update') {
      Alert.alert('Update Health Connect', 'Health Connect needs an update from Google Play first.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Google Play', onPress: () => void Linking.openURL(HEALTH_CONNECT_PLAY_URL).catch(() => {}) },
      ]);
      return;
    }
    if (status !== 'available') return;
    setBusy(true);
    try {
      const granted = await requestHealth({
        write: key === 'writeSessions',
        weight: key === 'readWeight',
        steps: key === 'readSteps',
      });
      setAccess(await healthAccess());
      const ok = key === 'writeSessions' ? granted.write : key === 'readWeight' ? granted.weight : granted.steps;
      if (!ok) {
        Alert.alert(
          `Not allowed in ${store}`,
          Platform.OS === 'ios'
            ? 'Allow Rust Strength in the Health app: Sharing > Apps > Rust Strength.'
            : 'Allow Rust Strength in Health Connect’s settings, then turn this on again.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open', onPress: () => void openHealthSettings() },
          ],
        );
        return;
      }
      saveHealthSettings(userId, changeHealthSetting(settings, key, true, Date.now()));
      if (key !== 'readSteps') void syncHealthAfterChange(userId, { weighIns: diary });
    } finally {
      setBusy(false);
    }
  };

  const unavailable = !name || status === 'unavailable';

  return (
    <Screen scroll edges={['left', 'right', 'bottom']} contentStyle={styles.content}>
      <Stack.Screen options={{ title: store }} />

      {unavailable ? (
        <Card>
          <Text style={text.bodyMuted}>
            {!name
              ? `This version of the app can’t use ${store}. Update the app to get it.`
              : Platform.OS === 'ios'
                ? 'This device doesn’t keep Health data.'
                : 'Health Connect isn’t available on this phone. It needs Android 9 or later.'}
          </Text>
        </Card>
      ) : null}

      {status === 'needs-update' ? (
        <Card>
          <Text style={text.bodyMuted}>Health Connect needs to be installed or updated from Google Play.</Text>
          <LinkRow label="Open Google Play" onPress={() => void Linking.openURL(HEALTH_CONNECT_PLAY_URL).catch(() => {})} />
        </Card>
      ) : null}

      <Card title={`Save to ${store}`}>
        <Row
          label="Workouts and runs"
          caption={
            'Each workout you finish here as strength training, and each run with its distance and active calories. ' +
            'Edits and deletes from the last 30 days follow. Workouts imported from other apps aren’t saved.'
          }
          value={!!settings?.writeSessions}
          allowed={access?.write}
          disabled={unavailable || busy || !settings}
          onChange={(v) => void toggle('writeSessions', v)}
        />
      </Card>

      <Card title={`Read from ${store}`}>
        <Row
          label="Body weight"
          caption={
            diary
              ? 'Adds your weight to the food diary’s weigh-ins, one a day, on days with none yet.'
              : 'Adds your weight to the food diary’s weigh-ins. The food diary is part of Rust Strength Pro.'
          }
          value={!!settings?.readWeight && diary}
          allowed={access?.weight}
          disabled={unavailable || busy || !settings || !diary}
          onChange={(v) => void toggle('readWeight', v)}
        />
        {Platform.OS === 'android' ? (
          <Row
            label="Count steps with Health Connect"
            caption="Today’s steps and the daily steps you share come from Health Connect, which your phone or watch fills in."
            value={!!settings?.readSteps}
            allowed={access?.steps}
            disabled={unavailable || busy || !settings}
            onChange={(v) => void toggle('readSteps', v)}
          />
        ) : null}
      </Card>

      {!unavailable ? (
        <Card>
          <Text style={text.caption}>
            {Platform.OS === 'ios'
              ? 'What’s read from Health stays on your phone, except weigh-ins added to the food diary, which are saved to your account like any weigh-in. Steps on iPhone come from its motion sensors, not Health. Health data is never used for ads.'
              : 'What’s read from Health Connect stays on your phone, except weigh-ins added to the food diary, and daily steps if you share them with friends. Health Connect data is never used for ads.'}
          </Text>
          <LinkRow
            label={Platform.OS === 'ios' ? 'Open the Health app' : 'Health Connect settings'}
            onPress={() => void openHealthSettings()}
          />
        </Card>
      ) : null}
    </Screen>
  );
}

function Row({
  label,
  caption,
  value,
  allowed,
  onChange,
  disabled,
}: {
  label: string;
  caption: string;
  value: boolean;
  /** What the store allows now; undefined while unknown. */
  allowed: boolean | undefined;
  onChange: (v: boolean) => void;
  disabled: boolean;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text style={[text.body, disabled && styles.dim]}>{label}</Text>
        <Text style={text.caption}>{caption}</Text>
        {value && allowed === false ? (
          <Text style={styles.warning}>Not allowed at the moment, so nothing is synced. Allow it in the settings below.</Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.primary, false: colors.border }}
        accessibilityLabel={label}
      />
    </View>
  );
}

function LinkRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.linkRow} onPress={onPress} accessibilityRole="button">
      <Text style={text.body}>{label}</Text>
      <Text style={styles.chev}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  chev: { color: colors.textFaint, fontSize: 22, fontWeight: '700' },
  dim: { color: colors.textFaint },
  warning: { ...text.caption, color: colors.warning },
  flex: { flex: 1 },
});
