import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NumberStepper } from './NumberStepper';
import { SettingsSheet } from './SettingsSheet';
import { formatPerSide, formatPlate, loadPlates, PLATE_SIZES, platesOf, type Loading, type PlateUnit } from '@/domain/plates';
import { setPlateSetup, usePlateSetup } from '@/lib/plateSetup';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/**
 * What to put on each side of the bar for the weight in the field, and the
 * bar and plates the user has. Changes are saved on the phone, per unit.
 */
export function PlateSheet({
  visible,
  onClose,
  unit,
  target,
  onUse,
}: {
  visible: boolean;
  onClose: () => void;
  unit: PlateUnit;
  target: number;
  /** Puts a loadable total in the weight field. */
  onUse: (total: number) => void;
}) {
  const setup = usePlateSetup(unit);
  const result = loadPlates(target, setup.bar, platesOf(setup));
  const togglePlate = (size: number) => {
    const has = setup.plates.includes(size);
    const plates = PLATE_SIZES[unit].filter((p) => (p === size ? !has : setup.plates.includes(p)));
    setPlateSetup(unit, { ...setup, plates });
  };

  return (
    <SettingsSheet visible={visible} title={`${formatPlate(target)} ${unit}`} onClose={onClose}>
      {result.exact ? (
        <View style={styles.block}>
          <Text style={text.label}>EACH SIDE</Text>
          {result.exact.perSide.length > 0 ? (
            <PlateRow perSide={result.exact.perSide} />
          ) : (
            <Text style={text.body}>Just the bar.</Text>
          )}
          <Text style={text.caption}>
            On a {formatPlate(setup.bar)} {unit} bar.
          </Text>
        </View>
      ) : (
        <View style={styles.block}>
          <Text style={text.body}>
            {target < setup.bar
              ? `That's lighter than the ${formatPlate(setup.bar)} ${unit} bar.`
              : `${formatPlate(target)} ${unit} can't be made with these plates.`}
          </Text>
          {[result.lower, result.higher].map((option) =>
            option ? <Option key={option.total} option={option} unit={unit} onUse={() => onUse(option.total)} /> : null,
          )}
        </View>
      )}

      <NumberStepper
        label={`Bar (${unit})`}
        value={setup.bar}
        onChange={(bar) => setPlateSetup(unit, { ...setup, bar })}
        step={unit === 'kg' ? 2.5 : 5}
        precision={2}
        min={0}
        max={200}
      />

      <View style={styles.block}>
        <Text style={text.label}>PLATES YOU HAVE</Text>
        <View style={styles.chips}>
          {PLATE_SIZES[unit].map((size) => {
            const on = setup.plates.includes(size);
            return (
              <Pressable
                key={size}
                onPress={() => togglePlate(size)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${formatPlate(size)} ${unit} plates`}
                hitSlop={4}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{formatPlate(size)}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={text.caption}>Saved on this phone.</Text>
      </View>
    </SettingsSheet>
  );
}

/** One side's plates, largest first, as tiles. */
function PlateRow({ perSide }: { perSide: number[] }) {
  return (
    <View style={styles.plates} accessible accessibilityLabel={`Each side: ${perSide.map(formatPlate).join(', ')}`}>
      {perSide.map((p, i) => (
        <View key={i} style={styles.plate}>
          <Text style={styles.plateText}>{formatPlate(p)}</Text>
        </View>
      ))}
    </View>
  );
}

function Option({ option, unit, onUse }: { option: Loading; unit: string; onUse: () => void }) {
  return (
    <Pressable
      onPress={onUse}
      accessibilityRole="button"
      accessibilityLabel={`Use ${formatPlate(option.total)} ${unit}`}
      style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
    >
      <View style={styles.optionMain}>
        <Text style={text.body}>
          {formatPlate(option.total)} {unit}
        </Text>
        <Text style={text.caption}>
          {option.perSide.length > 0 ? `Each side: ${formatPerSide(option.perSide)}` : 'Just the bar'}
        </Text>
      </View>
      <Text style={styles.use}>Use</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  plates: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  plate: {
    minWidth: 48,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.posterLift,
    alignItems: 'center',
  },
  plateText: { color: colors.posterLiftInk, fontSize: 18, fontWeight: '800' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  optionPressed: { backgroundColor: colors.border },
  optionMain: { flex: 1, gap: 2 },
  use: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minWidth: 52,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  chipTextOn: { color: colors.onPrimary },
});
