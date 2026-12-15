import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';

import { BodyFigure, type FigurePalette } from '../BodyChart';
import { TrophyIcon } from '../TrophyIcon';
import { CardFrame, CardText, StatRow, cardColors } from './cardParts';
import { buildBodyChart } from '@/domain/bodyChart';
import type { RecapCard } from '@/domain/shareCard';

/** The body figure in rust, as on the workout card. */
const FIGURE: FigurePalette = {
  levels: { none: '#1E242C', light: '#6E3416', solid: cardColors.rust, heavy: cardColors.rustLight },
  outline: '#38404A',
  body: '#161B22',
};

/** The monthly recap's card: the month's volume, numbers, records, best lift and muscles. */
export function RecapShareCard({ card, ref }: { card: RecapCard; ref?: Ref<View> }) {
  const regions = buildBodyChart(card.muscles);
  const recordCount = card.records.length + card.moreRecords;

  return (
    <CardFrame ref={ref} kicker="MONTHLY RECAP" topRight={card.subtitle}>
      <CardText style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
        {card.title}
      </CardText>

      <View>
        <View style={styles.volumeRow}>
          <CardText style={styles.volume} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {card.volume}
          </CardText>
          <CardText style={styles.volumeLabel}>{card.volumeLabel}</CardText>
        </View>
        {card.comparison ? <CardText style={styles.comparison}>{card.comparison}</CardText> : null}
        {card.changeLine ? (
          <CardText style={styles.change} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {card.changeLine}
          </CardText>
        ) : null}
      </View>

      <StatRow stats={card.stats} />

      {card.records.length > 0 ? (
        <View style={styles.records}>
          <CardText style={styles.recordsTitle}>
            {recordCount} PERSONAL RECORD{recordCount === 1 ? '' : 'S'}
          </CardText>
          {card.records.map((r, i) => (
            <View key={`${r.name}-${i}`} style={styles.recordRow}>
              <TrophyIcon glyph="stack" tier="gold" size={24} />
              <View style={styles.recordMain}>
                <CardText style={styles.recordName} numberOfLines={1}>
                  {r.name}
                </CardText>
                <CardText style={styles.recordDetail} numberOfLines={1}>
                  {r.detail}
                </CardText>
              </View>
              <CardText style={styles.recordValue}>{r.value}</CardText>
            </View>
          ))}
          {card.moreRecords > 0 ? <CardText style={styles.more}>+{card.moreRecords} more</CardText> : null}
        </View>
      ) : null}

      <View style={styles.bottom}>
        <View style={styles.figureColumn}>
          <View style={styles.figures}>
            <BodyFigure regions={regions} side="front" width={54} palette={FIGURE} label={false} />
            <BodyFigure regions={regions} side="back" width={54} palette={FIGURE} label={false} />
          </View>
          {card.muscleLine ? (
            <CardText style={styles.muscleLine} numberOfLines={2}>
              {card.muscleLine}
            </CardText>
          ) : null}
        </View>
        <View style={styles.side}>
          {card.bestLift ? (
            <View style={styles.panel}>
              <CardText style={styles.sectionLabel}>BEST LIFT</CardText>
              <CardText style={styles.liftName} numberOfLines={1}>
                {card.bestLift.name}
              </CardText>
              <CardText style={styles.liftValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {card.bestLift.value}
              </CardText>
              <CardText style={styles.liftDetail} numberOfLines={1}>
                {card.bestLift.detail}
              </CardText>
            </View>
          ) : null}
          {card.runLine ? (
            <View style={styles.panel}>
              <CardText style={styles.sectionLabel}>RUNNING</CardText>
              <CardText style={styles.liftName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {card.runLine}
              </CardText>
            </View>
          ) : null}
        </View>
      </View>
    </CardFrame>
  );
}

const styles = StyleSheet.create({
  title: { color: cardColors.text, fontSize: 34, fontWeight: '900', letterSpacing: -0.5 },
  volumeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  volume: {
    color: cardColors.text,
    fontSize: 50,
    fontWeight: '900',
    letterSpacing: -1.5,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  volumeLabel: { color: cardColors.muted, fontSize: 15, fontWeight: '700' },
  comparison: { color: cardColors.rustLight, fontSize: 13, fontWeight: '700', marginTop: -2 },
  change: { color: cardColors.steel, fontSize: 12, fontWeight: '700', marginTop: 4, fontVariant: ['tabular-nums'] },
  records: {
    borderWidth: 1,
    borderColor: 'rgba(245,177,76,0.45)',
    backgroundColor: 'rgba(245,177,76,0.07)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 7,
  },
  recordsTitle: { color: cardColors.gold, fontSize: 10.5, fontWeight: '900', letterSpacing: 1.6 },
  recordRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recordMain: { flex: 1, gap: 1 },
  recordName: { color: cardColors.text, fontSize: 13, fontWeight: '800' },
  recordDetail: { color: cardColors.muted, fontSize: 10.5, fontWeight: '500' },
  recordValue: { color: cardColors.gold, fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
  more: { color: cardColors.faint, fontSize: 10.5, fontWeight: '700' },
  bottom: { flex: 1, flexDirection: 'row', gap: 14, overflow: 'hidden' },
  figureColumn: { width: 112, gap: 6 },
  figures: { flexDirection: 'row', gap: 4 },
  muscleLine: { color: cardColors.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
  side: { flex: 1, gap: 8 },
  panel: {
    backgroundColor: cardColors.panel,
    borderWidth: 1,
    borderColor: cardColors.line,
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 10,
    gap: 2,
  },
  sectionLabel: { color: cardColors.muted, fontSize: 9.5, fontWeight: '800', letterSpacing: 1.4 },
  liftName: { color: cardColors.text, fontSize: 13, fontWeight: '800' },
  liftValue: { color: cardColors.text, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  liftDetail: { color: cardColors.muted, fontSize: 10.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
