// The Pro banners' history: two notes at once must both be kept.
import { notePromoDismissed, notePromoShown, readPromoHistory } from '../src/lib/promoHistory';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    // A slow read, so overlapping updates would both read the old value.
    getItem: (k: string) => {
      const value = mockStore.get(k) ?? null; // read now, answered later
      return new Promise((r) => setTimeout(() => r(value), 5));
    },
    setItem: async (k: string, v: string) => void mockStore.set(k, v),
  },
}));

describe('promo history', () => {
  it('keeps both notes when two banners write at once', async () => {
    await Promise.all([notePromoShown('feed', 100), notePromoDismissed('summary', 200), notePromoShown('summary', 300)]);
    const h = await readPromoHistory();
    expect(h.shown.feed).toBe(100);
    expect(h.dismissed.summary).toBe(200);
    expect(h.shown.summary).toBe(300);
  });
});
