/** Minimal invoice shape needed to pick which one a bank payment settles. */
export type PayableInvoice = {
  id: number
  date: string
  closing_date: string
  balance_cents: number
}

export type CardInvoices<T extends PayableInvoice> = {
  cardId: number
  invoices: T[]
}

export type PickedInvoice = {
  cardId: number
  invoiceId: number
}

function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${b.slice(0, 10)}T00:00:00Z`)
  return Math.abs(Math.round(ms / 86_400_000))
}

type Ranked = {
  cardId: number
  invoiceId: number
  amountMatch: boolean
  closed: boolean
  distance: number
}

function compareRanked(a: Ranked, b: Ranked): number {
  if (a.amountMatch !== b.amountMatch) return a.amountMatch ? -1 : 1
  if (a.closed !== b.closed) return a.closed ? -1 : 1
  return a.distance - b.distance
}

/**
 * Pick the invoice a bank "pagamento de fatura" settles.
 *
 * Fixed-amount cards (recurring charge, installments) have many unpaid
 * invoices with the same balance, so amount alone is ambiguous. Among unpaid
 * invoices we prefer: exact balance match → already closed on the payment
 * date → due date nearest to the payment date.
 *
 * Without any amount match, only guess when there is a single card.
 */
export function pickInvoiceForPayment<T extends PayableInvoice>(
  cards: CardInvoices<T>[],
  paymentDate: string,
  amountCents: number,
): PickedInvoice | null {
  const target = Math.abs(amountCents)
  const day = paymentDate.slice(0, 10)
  const ranked: Ranked[] = cards.flatMap(({ cardId, invoices }) =>
    invoices
      .filter((invoice) => invoice.balance_cents !== 0)
      .map((invoice) => ({
        cardId,
        invoiceId: invoice.id,
        amountMatch: Math.abs(invoice.balance_cents) === target,
        closed: invoice.closing_date <= day,
        distance: daysBetween(invoice.date, day),
      })),
  )
  ranked.sort(compareRanked)
  const best = ranked[0]
  if (!best) return null
  if (!best.amountMatch && cards.length !== 1) return null
  return { cardId: best.cardId, invoiceId: best.invoiceId }
}
