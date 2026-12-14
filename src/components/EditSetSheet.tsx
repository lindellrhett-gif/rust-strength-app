import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { ModalScreen } from './ModalScreen';
import { NumberStepper } from './NumberStepper';
import { RpeSelector } from './RpeSelector';
import type { SetWithRefs } from '@/data/sets';
import { MAX_REPS } from '@/domain/recommender';
import {
  editValueLabel,
  editableValue,
  isLiveChanged,
  patchForLiveEdit,
  setKind,
  type LiveSetEdit,
  type SetPatch,
} from '@/domain/workoutEdit';
import { colors } from '@/theme/colors';
import { spacing, text } from '@/theme/typography';

/**
 * Fix or delete a set mid-workout: tap a set on the workout screen. The same
 * numbers the Review screen edits after Finish, plus the RPE, so a typo or a
 * mis-slid RPE doesn't have to wait for the end of the session (or skew the
 * next suggestion until then). Saving and deleting work with no signal.
 */
export function EditSetSheet({
  set,
  openKey,
  title,
  unit,
  onSave,
  onDelete,
  onClose,
}: {
  /** The set being edited; null keeps the sheet closed. */
  set: SetWithRefs | null;
  /** Changes on every opening, so each starts from the set as saved. */
  openKey: number;
  /** e.g. "Set 2 · Barbell Bench Press". */
  title: string;
  unit: string;
  onSave: (patch: SetPatch & { rpe: number | null }) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  // The last set shown stays on screen while the sheet slides away.
  const [last, setLast] = useState<{ set: SetWithRefs; title: string } | null>(null);
  if (set && (last?.set !== set || last.title !== title)) setLast({ set, title });
  return (
    <ModalScreen visible={set != null} onRequestClose={onClose}>
      {/* Keyed so each set opens on its own numbers, not the last one's draft. */}
      {last ? (
        <EditSetBody
          key={`${last.set.id}:${openKey}`}
          set={last.set}
          title={last.title}
          unit={unit}
          onSave={onSave}
          onDelete={onDelete}
          onClose={onClose}
        />
      ) : null}
    </ModalScreen>
  );
}

function EditSetBody({
  set,
  title,
  unit,
  onSave,
  onDelete,
  onClose,
}: {
  set: SetWithRefs;
  title: string;
  unit: string;
  onSave: (patch: SetPatch & { rpe: number | null }) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const kind = setKind(set);
  const [edit, setEdit] = useState<LiveSetEdit>({ value: editableValue(set), reps: set.reps, rpe: set.rpe });
  const changed = isLiveChanged(set, edit);
  // As on the Add set screen, a weighted set needs a weight.
  const invalid = kind === 'weighted' && !(edit.value > 0);

  const save = () => {
    if (invalid) return;
    if (changed) onSave(patchForLiveEdit(set, edit));
    onClose();
  };

  return (
    <>
      <View style={styles.head}>
        <Text style={[text.title, styles.title]} numberOfLines={1}>
          {title}
        </Text>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
          <Text style={styles.close}>Cancel</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.row}>
          <View style={styles.cell}>
            <NumberStepper
              label={editValueLabel(kind, unit)}
              value={edit.value}
              onChange={(value) => setEdit({ ...edit, value })}
              min={kind === 'timed' ? 1 : 0}
              max={kind === 'timed' ? 3600 : 2000}
              step={kind === 'timed' ? 5 : (set.machine?.increment ?? 5)}
              precision={kind === 'timed' ? 0 : 1}
            />
          </View>
          {kind !== 'timed' ? (
            <View style={styles.cell}>
              <NumberStepper
                label="Reps"
                value={edit.reps}
                onChange={(reps) => setEdit({ ...edit, reps })}
                min={1}
                max={MAX_REPS}
              />
            </View>
          ) : null}
        </View>
        {!set.is_warmup ? <RpeSelector value={edit.rpe} onChange={(rpe) => setEdit({ ...edit, rpe })} /> : null}
        <Button label={changed ? 'Save changes' : 'Done'} size="lg" onPress={save} disabled={invalid} />
        <Button label="Delete set" variant="danger" onPress={onDelete} />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { flex: 1 },
  close: { color: colors.primary, fontWeight: '700', fontSize: 16 },
  body: { padding: spacing.lg, gap: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.sm },
  cell: { flex: 1 },
});
