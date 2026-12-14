import { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { keyboardAware } from './keyboard';
import { ModalScreen } from './ModalScreen';
import { pinFirst } from '@/domain/recentExercises';
import { search } from '@/domain/search';
import { colors } from '@/theme/colors';
import { radius, spacing, text } from '@/theme/typography';

export interface Option {
  id: string;
  label: string;
  sublabel?: string;
}

interface SelectSheetProps {
  visible: boolean;
  title: string;
  options: Option[];
  onSelect: (id: string) => void;
  onClose: () => void;
  /** Footer action, e.g. "＋ New exercise". */
  onCreate?: (query: string) => void;
  createLabel?: string;
  /**
   * Options to list first, under their own heading, while nothing is typed:
   * the exercises this person did most recently. A search covers everything.
   */
  pinned?: { title: string; ids: readonly string[]; restTitle: string };
}

type Row = { kind: 'header'; title: string } | { kind: 'option'; option: Option };

export function SelectSheet({
  visible,
  title,
  options,
  onSelect,
  onClose,
  onCreate,
  createLabel = 'Add new',
  pinned,
}: SelectSheetProps) {
  const [query, setQuery] = useState('');

  // Forgives a letter or two, so "bech press" still finds Bench Press.
  const rows = useMemo((): Row[] => {
    const asRows = (list: Option[]): Row[] => list.map((option) => ({ kind: 'option', option }));
    if (query.trim() || !pinned) return asRows(search(options, query));
    const { pinned: first, rest } = pinFirst(options, pinned.ids);
    if (first.length === 0) return asRows(rest);
    return [
      { kind: 'header', title: pinned.title },
      ...asRows(first),
      { kind: 'header', title: pinned.restTitle },
      ...asRows(rest),
    ];
  }, [options, query, pinned]);

  return (
    <ModalScreen visible={visible} onRequestClose={onClose}>
        <View style={styles.header}>
          <Text style={text.heading}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={styles.close}>Close</Text>
          </Pressable>
        </View>

        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search…"
          placeholderTextColor={colors.textFaint}
          style={styles.search}
          autoCorrect={false}
        />

        <FlatList
          data={rows}
          keyExtractor={(r) => (r.kind === 'header' ? `header:${r.title}` : r.option.id)}
          {...keyboardAware}
          contentContainerStyle={styles.list}
          renderItem={({ item: row }) =>
            row.kind === 'header' ? (
              <Text style={[text.label, styles.sectionTitle]} accessibilityRole="header">
                {row.title}
              </Text>
            ) : (
              <Pressable
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                onPress={() => {
                  onSelect(row.option.id);
                  setQuery('');
                }}
              >
                <Text style={text.body}>{row.option.label}</Text>
                {row.option.sublabel ? <Text style={text.caption}>{row.option.sublabel}</Text> : null}
              </Pressable>
            )
          }
          ListFooterComponent={
            onCreate ? (
              <Pressable
                style={({ pressed }) => [styles.create, pressed && styles.rowPressed]}
                onPress={() => {
                  onCreate(query.trim());
                  setQuery('');
                }}
              >
                <Text style={styles.createText}>
                  ＋ {createLabel}
                  {query.trim() ? ` “${query.trim()}”` : ''}
                </Text>
              </Pressable>
            ) : null
          }
        />
    </ModalScreen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.lg,
  },
  close: { color: colors.primary, fontSize: 16, fontWeight: '700' },
  search: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontSize: 16,
  },
  list: { padding: spacing.lg, gap: spacing.sm },
  row: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 2,
  },
  rowPressed: { backgroundColor: colors.surfaceRaised },
  sectionTitle: { marginTop: spacing.sm },
  create: {
    marginTop: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
  },
  createText: { color: colors.primary, fontSize: 15, fontWeight: '700' },
});
