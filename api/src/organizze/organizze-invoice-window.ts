/**
 * Organizze's `GET /credit_cards/:id/invoices` returns only the current
 * calendar year when no dates are sent, which hides next year's invoices in
 * December (e.g. January's bill). Ask for the previous year through the next.
 */
export function invoiceListWindow(todayIso: string): {
  startDate: string;
  endDate: string;
} {
  const year = Number(todayIso.slice(0, 4));
  return {
    startDate: `${year - 1}-01-01`,
    endDate: `${year + 1}-12-31`,
  };
}

export function todayIsoSaoPaulo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
