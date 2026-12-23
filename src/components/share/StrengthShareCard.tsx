import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import { BrandMark, CardFrame, CardText, cardColors } from './cardParts';
import type { StrengthCard } from '@/domain/shareCard';
import type { StrengthLevel } from '@/domain/strengthScore';

/** A level's ink on the card, climbing from steel through rust to gold. */
const LEVEL_INK: Record<StrengthLevel, string> = {
  beginner: cardColors.muted,
  novice: cardColors.steel,
  intermediate: cardColors.rustLight,
  advanced: cardColors.gold,
  elite: '#FFE3A3',
};

/**
 * The Strength Score's card: the score, then each main lift's level, and
 * only with the person's say-so the lifts themselves. Never the bodyweight
 * (src/domain/shareCard.ts buildStrengthCard).
 */
export function StrengthShareCard({ card, ref }: { card: StrengthCard; ref?: Ref<View> }) {
  return (
    <CardFrame ref={ref} kicker="STRENGTH SCORE" topRight={card.subtitle}>
      {card.hero ? (
        <View>
          <View style={styles.heroRow}>
            <CardText style={styles.hero} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {card.hero}
            </CardText>
            <CardText style={styles.heroLabel}>{card.heroLabel}</CardText>
          </View>
          {card.heroNote ? <CardText style={styles.heroNote}>{card.heroNote}</CardText> : null}
        </View>
      ) : (
        <View style={styles.markRow}>
          <BrandMark size={56} />
          <CardText style={styles.title}>Strength levels</CardText>
        </View>
      )}

      <View style={styles.lifts}>
        {card.lifts.map((l, i) => (
          <View
            key={l.name}
            style={[styles.liftRow, i < card.lifts.length - 1 || card.totalLine ? styles.divider : null]}
          >
            <View style={styles.liftMain}>
              <CardText style={styles.liftName} numberOfLines={1}>
                {l.name}
              </CardText>
              {l.value && l.level ? (
                <CardText style={styles.liftValue} numberOfLines={1}>
                  {l.value}
                </CardText>
              ) : null}
            </View>
            {l.level && l.levelLabel ? (
              <View style={[styles.pill, { borderColor: LEVEL_INK[l.level] }]}>
                <CardText style={[styles.pillText, { color: LEVEL_INK[l.level] }]}>{l.levelLabel.toUpperCase()}</CardText>
              </View>
            ) : l.value ? (
              <CardText style={styles.sideValue} numberOfLines={1}>
                {l.value}
              </CardText>
            ) : null}
          </View>
        ))}
        {card.totalLine ? <CardText style={styles.total}>{card.totalLine}</CardText> : null}
      </View>

      <View style={styles.spacer} />
      {card.footnote ? <CardText style={styles.footnote}>{card.footnote}</CardText> : null}
    </CardFrame>
  );
}

const styles = StyleSheet.create({
  heroRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  hero: {
    color: cardColors.text,
    fontSize: 84,
    fontWeight: '900',
    letterSpacing: -2,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  heroLabel: { color: cardColors.muted, fontSize: 16, fontWeight: '800' },
  heroNote: { color: cardColors.rustLight, fontSize: 13, fontWeight: '700', marginTop: -4 },
  markRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: cardColors.text, fontSize: 30, fontWeight: '900', letterSpacing: -0.5 },
  lifts: {
    backgroundColor: cardColors.panel,
    borderWidth: 1,
    borderColor: cardColors.line,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  liftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
  },
  divider: { borderBottomWidth: 1, borderBottomColor: cardColors.line },
  liftMain: { flex: 1, gap: 1 },
  liftName: { color: cardColors.text, fontSize: 16, fontWeight: '800' },
  liftValue: { color: cardColors.muted, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  sideValue: { color: cardColors.steel, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pill: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 10.5, fontWeight: '900', letterSpacing: 1.2 },
  total: { color: cardColors.steel, fontSize: 13, fontWeight: '800', paddingVertical: 9, fontVariant: ['tabular-nums'] },
  spacer: { flex: 1 },
  footnote: { color: cardColors.faint, fontSize: 10, fontWeight: '600' },
});
