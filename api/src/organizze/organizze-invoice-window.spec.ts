import {
  invoiceListWindow,
  todayIsoSaoPaulo,
} from './organizze-invoice-window';

describe('invoiceListWindow', () => {
  it('covers the previous year through the next so December sees January', () => {
    expect(invoiceListWindow('2026-12-02')).toEqual({
      startDate: '2025-01-01',
      endDate: '2027-12-31',
    });
  });

  it('keeps last year reachable in January', () => {
    expect(invoiceListWindow('2027-01-03').startDate).toBe('2026-01-01');
  });
});

describe('todayIsoSaoPaulo', () => {
  it('uses the São Paulo calendar day', () => {
    // 02:00 UTC on Jan 1 is still Dec 31 in São Paulo (UTC-3)
    expect(todayIsoSaoPaulo(new Date('2027-01-01T02:00:00Z'))).toBe(
      '2026-12-31',
    );
  });
});
