import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, View, type TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from './Button';
import { useKeyboardSafeSheet } from './sheetPlacement';
import { Field } from './Field';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

/** How long Android takes to hand a sheet that has just opened the keyboard, in ms. */
const WINDOW_READY = 100;

export interface TextPromptOptions {
  title: string;
  message?: string;
  defaultValue?: string;
  /** The field's label on Android, where the prompt is a sheet with a labelled field. */
  label?: string;
  /** The confirm button's label on Android. iOS's prompt says OK. */
  confirmLabel?: string;
  maxLength?: number;
  onSubmit: (value: string) => void;
}

/**
 * Asks for one line of text, like a name. iOS uses its own Alert.prompt, as
 * before; Android has no Alert.prompt, so there the same question appears as
 * a sheet. Render the returned element anywhere in the screen.
 */
export function useTextPrompt(): [React.ReactElement | null, (options: TextPromptOptions) => void] {
  const [open, setOpen] = useState<TextPromptOptions | null>(null);

  const ask = (options: TextPromptOptions) => {
    if (Platform.OS === 'ios') {
      Alert.prompt(
        options.title,
        options.message,
        (value) => options.onSubmit(value ?? ''),
        'plain-text',
        options.defaultValue ?? '',
      );
      return;
    }
    setOpen(options);
  };

  const element = open ? (
    <TextPromptSheet
      options={open}
      onClose={() => setOpen(null)}
      onSubmit={(value) => {
        setOpen(null);
        open.onSubmit(value);
      }}
    />
  ) : null;

  return [element, ask];
}

function TextPromptSheet({
  options,
  onClose,
  onSubmit,
}: {
  options: TextPromptOptions;
  onClose: () => void;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState(options.defaultValue ?? '');
  const placement = useKeyboardSafeSheet();
  const ready = value.trim().length > 0;
  const input = useRef<TextInput>(null);
  // Not autoFocus: that comes before the sheet's window can have the keyboard, so the cursor is there and no keys are.
  const focus = () => setTimeout(() => input.current?.focus(), WINDOW_READY);

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onShow={focus}
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView style={[styles.backdrop, placement.backdrop]} behavior="padding">
        <SafeAreaView style={[styles.sheet, placement.sheet]} edges={['bottom', 'left', 'right']}>
          <Text style={text.heading}>{options.title}</Text>
          {options.message ? <Text style={text.bodyMuted}>{options.message}</Text> : null}
          <Field
            ref={input}
            label={options.label ?? 'Name'}
            value={value}
            onChangeText={setValue}
            maxLength={options.maxLength ?? 60}
            returnKeyType="done"
            onSubmitEditing={() => ready && onSubmit(value)}
          />
          <View style={styles.actions}>
            <Button label="Cancel" variant="ghost" onPress={onClose} />
            <Button label={options.confirmLabel ?? 'Save'} onPress={() => onSubmit(value)} disabled={!ready} />
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
