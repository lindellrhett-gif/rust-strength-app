import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from './Button';
import { ModalScreen } from './ModalScreen';
import { NumberStepper } from './NumberStepper';
import { RpeSelector } from './RpeSelector';
import type { SetWithRefs } from '@/data/sets';
import { parseInlineNumber } from '@/domain/inlineEdit';
import { MAX_REPS } from '@/domain/recommender';
import {
  editValueLabel,
  editableValue,
  isLiveChanged,
  liveEditProblem,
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
  // The set as it was when the sheet opened. Only what was changed here is
  // written, over the latest copy, so a fix that synced in from another phone
  // meanwhile isn't overwritten by the numbers this sheet opened with.
  const [opened] = useState(set);
  const [draft, setEdit] = useState<LiveSetEdit>({ value: editableValue(set), reps: set.reps, rpe: set.rpe });
  const edit: LiveSetEdit = {
    value: isLiveChanged(opened, { ...draft, reps: opened.reps, rpe: opened.rpe }) ? draft.value : editableValue(set),
    reps: draft.reps !== opened.reps ? draft.reps : set.reps,
    rpe: draft.rpe !== opened.rpe ? draft.rpe : set.rpe,
  };
  const changed = isLiveChanged(set, edit);
  // As on the Add set screen: a weighted set needs a weight, and assistance
  // has to stay under the bodyweight the set was logged at.
  const problem = liveEditProblem(set, edit);
  const invalid = problem != null;
  const valueRules = {
    min: kind === 'timed' ? 1 : 0,
    max: kind === 'timed' ? 3600 : 2000,
    precision: kind === 'timed' ? 0 : 1,
  };
  const repRules = { min: 1, max: MAX_REPS, precision: 0 };
  // Save can be tapped with the keyboard still up, before the field commits,
  // so what's typed is kept as it's typed.
  // A field emptied with backspace goes back to the saved number, as the
  // stepper does when it loses focus.
  const saved = { value: editableValue(opened), reps: opened.reps };
  const typed = (field: 'value' | 'reps', rules: typeof repRules) => (raw: string) => {
    const n = parseInlineNumber(raw, rules);
    setEdit((e) => ({ ...e, [field]: n ?? saved[field] }));
  };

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
              onChange={(value) => setEdit((e) => ({ ...e, value }))}
              onTyping={typed('value', valueRules)}
              min={valueRules.min}
              max={valueRules.max}
              step={kind === 'timed' ? 5 : (set.machine?.increment ?? 5)}
              precision={valueRules.precision}
            />
          </View>
          {kind !== 'timed' ? (
            <View style={styles.cell}>
              <NumberStepper
                label="Reps"
                value={edit.reps}
                onChange={(reps) => setEdit((e) => ({ ...e, reps }))}
                onTyping={typed('reps', repRules)}
                min={repRules.min}
                max={repRules.max}
              />
            </View>
          ) : null}
        </View>
        {!set.is_warmup ? <RpeSelector value={edit.rpe} onChange={(rpe) => setEdit((e) => ({ ...e, rpe }))} /> : null}
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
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
  problem: { ...text.caption, color: colors.danger, textAlign: 'center' },
});
