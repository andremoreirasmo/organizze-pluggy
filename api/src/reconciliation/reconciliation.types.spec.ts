import {
  installmentSeriesAmountCents,
  isInstallmentPurchase,
  remainingInstallments,
  resolveInstallmentOverride,
} from './reconciliation.types';

describe('resolveInstallmentOverride', () => {
  const noOf = { installmentNumber: null, totalInstallments: null };

  it('keeps Open Finance values when nothing is typed', () => {
    expect(
      resolveInstallmentOverride(
        { installmentNumber: 2, totalInstallments: 5 },
        {},
      ),
    ).toEqual({ ok: true, installmentNumber: 2, totalInstallments: 5 });
  });

  it('turns a single purchase into a series from parcel 1', () => {
    expect(resolveInstallmentOverride(noOf, { totalInstallments: 2 })).toEqual({
      ok: true,
      installmentNumber: 1,
      totalInstallments: 2,
    });
  });

  it('accepts a later current parcel', () => {
    expect(
      resolveInstallmentOverride(noOf, {
        installmentNumber: 3,
        totalInstallments: 10,
      }),
    ).toEqual({ ok: true, installmentNumber: 3, totalInstallments: 10 });
  });

  it('rejects current above total and out-of-range totals', () => {
    expect(
      resolveInstallmentOverride(noOf, {
        installmentNumber: 4,
        totalInstallments: 3,
      }).ok,
    ).toBe(false);
    expect(resolveInstallmentOverride(noOf, { totalInstallments: 49 }).ok).toBe(
      false,
    );
    expect(resolveInstallmentOverride(noOf, { totalInstallments: 0 }).ok).toBe(
      false,
    );
  });
});

describe('installmentSeriesAmountCents', () => {
  it('multiplies the parcel by the series length so Organizze splits back to the parcel', () => {
    expect(installmentSeriesAmountCents(-29000, 5)).toBe(-145000);
    expect(installmentSeriesAmountCents(29000, 5)).toBe(145000);
  });

  it('keeps single-shot amounts unchanged', () => {
    expect(installmentSeriesAmountCents(-29000, 1)).toBe(-29000);
    expect(installmentSeriesAmountCents(-29000, 0)).toBe(-29000);
  });
});

describe('remainingInstallments', () => {
  it('returns 0/1 for non-series totals', () => {
    expect(remainingInstallments(1, 1)).toBe(1);
    expect(remainingInstallments(null, 1)).toBe(1);
    expect(remainingInstallments(null, null)).toBe(0);
  });

  it('counts from the current parcel through the end', () => {
    expect(remainingInstallments(1, 12)).toBe(12);
    expect(remainingInstallments(3, 12)).toBe(10);
    expect(remainingInstallments(12, 12)).toBe(1);
  });

  it('treats null current as the first parcel', () => {
    expect(remainingInstallments(null, 6)).toBe(6);
    expect(remainingInstallments(undefined, 6)).toBe(6);
  });

  it('clamps when current is past total', () => {
    expect(remainingInstallments(15, 12)).toBe(1);
  });
});

describe('isInstallmentPurchase', () => {
  it('is true only when total > 1', () => {
    expect(
      isInstallmentPurchase({ installmentNumber: 1, totalInstallments: 12 }),
    ).toBe(true);
    expect(
      isInstallmentPurchase({ installmentNumber: 1, totalInstallments: 1 }),
    ).toBe(false);
  });
});
