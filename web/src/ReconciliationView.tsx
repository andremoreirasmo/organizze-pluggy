import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { BottomSheet } from './BottomSheet'
import { CategoryPicker, type CategoryOption } from './CategoryPicker'
import { TagPicker, type TagOption } from './TagPicker'
import { ConfirmDialog } from './ConfirmDialog'
import { CreditCardPicker } from './CreditCardPicker'
import { FilterDropdown } from './FilterDropdown'
import { OptionPicker } from './OptionPicker'
import {
  InvoicePicker,
  formatInvoiceDate,
  invoiceOptionLabel,
} from './InvoicePicker'
import { CardLendModal } from './CardLendModal'
import { MoneyInput } from './MoneyInput.tsx'
import { MonthNavigator } from './MonthNavigator'
import { formatBrlFromCents } from './moneyMask'
import { pickInvoiceForPayment } from './invoicePaymentPick'
import { PullToRefresh } from './PullToRefresh'
import {
  monthParamForUrl,
  patchSearchParams,
  readAccountParam,
  readKindParam,
  readQueryParam,
  resolveYearMonth,
  ROUTES,
  searchParamsEqual,
  type ReconciliationKindFilter,
} from './routes'

export type ReconciliationKind =
  | 'bank'
  | 'credit_purchase'
  | 'invoice_payment_candidate'
  | 'same_person_transfer'

export type TransferCounterpartHint = {
  pluggyId: string
  accountName: string
  accountNickname: string | null
  accountNumberLast4: string | null
  mappedOrganizzeTargetId: number
  organizzeAmountCents: number
  date: string
}

export type MatchCandidate = {
  organizzeTransactionId: number
  description: string
  date: string
  amountCents: number
  paid: boolean
  recurring: boolean
  accountId: number | null
  accountName: string | null
  creditCardId: number | null
  creditCardName: string | null
  creditCardInvoiceId: number | null
  categoryId: number | null
  categoryName: string | null
  installment: number | null
  totalInstallments: number | null
  score: number
  amountDiffCents: number
  daysDiff: number
  fromHistory?: boolean
}

export type QueuePluggyTransaction = {
  id: string
  description: string
  amount: number
  amountCents: number
  organizzeAmountCents: number
  date: string
  currencyCode: string | null
  amountInAccountCurrency: number | null
  amountInAccountCurrencyCents: number | null
  kind: ReconciliationKind
  accountName: string
  accountType: string | null
  mappedTargetType: 'account' | 'credit_card'
  mappedOrganizzeTargetId: number
  accountNumberLast4: string | null
  accountOwner: string | null
  accountNickname: string | null
  category: string | null
  operationType: string | null
  installmentNumber: number | null
  totalInstallments: number | null
  purchaseDate: string | null
  totalPurchaseAmount: number | null
  transferCounterpart: TransferCounterpartHint | null
}

export type HistorySuggestion = {
  source: 'imported' | 'linked' | 'mixed'
  confidence: number
  occurrences: number
  samplePluggyDescription: string
  categoryId: number | null
  categoryName: string | null
  tags: string[]
  suggestedOrganizzeDescription: string | null
  preferredOrganizzeDescription: string | null
}

export type ReconciliationQueueItem = {
  pluggy: QueuePluggyTransaction
  suggestions: MatchCandidate[]
  historySuggestion?: HistorySuggestion | null
}

export type ReconciliationQueueResponse = {
  from: string
  to: string
  items: ReconciliationQueueItem[]
  unmappedPluggyAccounts: Array<{
    id: string
    name: string
    type: string | null
    subtype: string | null
  }>
}

export type IgnoredSnapshot = {
  description: string
  amountCents: number
  organizzeAmountCents: number
  date: string
  accountName: string
  kind: ReconciliationKind
  installmentNumber: number | null
  totalInstallments: number | null
  organizzeTransactionId?: number | null
  organizzeDescription?: string | null
  organizzeAccountName?: string | null
  organizzeTargetType?: 'account' | 'credit_card' | null
  organizzeLinkedAmountCents?: number | null
  organizzeRecurring?: boolean | null
  wasPaidBeforeLink?: boolean | null
}

export type IgnoredItem = {
  id: string
  pluggyTransactionId: string
  providerId: string | null
  notes: string | null
  createdAt: string
  snapshot: IgnoredSnapshot | null
}

export type DoneDecision = 'LINKED' | 'IMPORTED' | 'INVOICE_PAYMENT'

export type DoneItem = {
  id: string
  pluggyTransactionId: string
  providerId: string | null
  decision: DoneDecision
  notes: string | null
  createdAt: string
  snapshot: IgnoredSnapshot | null
}

export type OrganizzeCategory = CategoryOption

export type OrganizzeCreditCard = {
  id: number
  name: string
  archived: boolean
  /** Conta bancária padrão do cartão no Organizze para pagar fatura. */
  payment_account_id?: number | null
}

export type OrganizzeAccount = {
  id: number
  name: string
  archived: boolean
}

export type OrganizzeInvoice = {
  id: number
  date: string
  starting_date: string
  closing_date: string
  amount_cents: number
  balance_cents: number
  credit_card_id: number
}

type OrganizzeTransactionRow = {
  id: number
  description: string
  date: string
  paid: boolean
  amount_cents: number
  total_installments: number
  installment: number
  recurring: boolean
  account_id: number | null
  category_id: number | null
  notes: string | null
  credit_card_id: number | null
  credit_card_invoice_id: number | null
}

type ApiFetch = <T>(path: string, init?: RequestInit) => Promise<T>

type ActionKind =
  | 'link'
  | 'import'
  | 'invoice'
  | 'ignore'
  | 'transfer'
  | 'card-lend'

type ActionState = {
  pluggyId: string
  kind: ActionKind
  candidateId: number | null
  phase: 'working' | 'refreshing'
  message: string
}

function monthBounds(yearMonth: string): { from: string; to: string } {
  const [year, month] = yearMonth.split('-').map(Number)
  const from = `${yearMonth}-01`
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const to = `${yearMonth}-${String(lastDay).padStart(2, '0')}`
  return { from, to }
}

function currentYearMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function formatBRL(amountCents: number): string {
  return (amountCents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

function formatMoney(amountCents: number, currencyCode: string): string {
  const code = currencyCode.trim().toUpperCase() || 'BRL'
  try {
    return (amountCents / 100).toLocaleString('pt-BR', {
      style: 'currency',
      currency: code,
    })
  } catch {
    return `${code} ${(amountCents / 100).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`
  }
}

function isForeignCurrency(currencyCode: string | null | undefined): boolean {
  return Boolean(currencyCode && currencyCode.toUpperCase() !== 'BRL')
}

function PluggyAmountDisplay({
  pluggy,
  className,
  editableCents,
  onEditableCentsChange,
  disabled = false,
}: {
  pluggy: Pick<
    QueuePluggyTransaction,
    | 'organizzeAmountCents'
    | 'amountCents'
    | 'currencyCode'
    | 'amountInAccountCurrencyCents'
  >
  className?: string
  /** When set with onEditableCentsChange, the BRL amount becomes an inline editor. */
  editableCents?: number | null
  onEditableCentsChange?: (cents: number | null) => void
  disabled?: boolean
}) {
  const foreign = isForeignCurrency(pluggy.currencyCode)
  const currency = (pluggy.currencyCode ?? 'BRL').toUpperCase()
  const editable =
    editableCents !== undefined && typeof onEditableCentsChange === 'function'
  const effectiveCents = editable
    ? (editableCents ?? pluggy.organizzeAmountCents)
    : pluggy.organizzeAmountCents
  const signClass = effectiveCents < 0 ? 'neg' : effectiveCents > 0 ? 'pos' : ''
  const inputSize = Math.min(
    12,
    Math.max(
      4,
      formatBrlFromCents(effectiveCents, true).length || 4,
    ),
  )

  if (foreign) {
    const original = formatMoney(pluggy.amountCents, currency)
    return (
      <div
        className={`recon-amount${className ? ` ${className}` : ''} ${signClass}`}
      >
        <strong>{original}</strong>
        {editable ? (
          <label className="recon-amount-edit">
            <span className="recon-amount-fx">≈ R$</span>
            <MoneyInput
              className="recon-amount-input"
              valueCents={editableCents}
              size={inputSize}
              disabled={disabled}
              allowNegative
              aria-label="Valor no Organizze ao vincular"
              title="Valor no Organizze ao vincular"
              onChangeCents={onEditableCentsChange}
            />
          </label>
        ) : pluggy.amountInAccountCurrencyCents !== null &&
          pluggy.amountInAccountCurrencyCents !== undefined ? (
          <span className="recon-amount-fx">
            ≈ {formatBRL(pluggy.organizzeAmountCents)}
          </span>
        ) : null}
      </div>
    )
  }

  if (editable) {
    return (
      <label
        className={`recon-amount is-editable${className ? ` ${className}` : ''} ${signClass}`}
        title="Valor no Organizze ao vincular"
      >
        <span className="recon-amount-currency" aria-hidden>
          R$
        </span>
        <MoneyInput
          className="recon-amount-input"
          valueCents={editableCents}
          size={inputSize}
          disabled={disabled}
          allowNegative
          aria-label="Valor no Organizze ao vincular"
          onChangeCents={onEditableCentsChange}
        />
      </label>
    )
  }

  return (
    <div
      className={`recon-amount${className ? ` ${className}` : ''} ${signClass}`}
    >
      {formatBRL(pluggy.organizzeAmountCents)}
    </div>
  )
}

function formatDateBR(isoDate: string): string {
  return formatInvoiceDate(isoDate)
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

function shiftIsoDate(isoDate: string, days: number): string {
  const utc = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`)
  utc.setUTCDate(utc.getUTCDate() + days)
  return utc.toISOString().slice(0, 10)
}

const PLUGGY_NOTE_RE = /\[pluggy:[0-9a-fA-F-]{36}\]/

function notesAlreadyLinked(notes: string | null): boolean {
  return Boolean(notes && PLUGGY_NOTE_RE.test(notes))
}

function toSearchCandidate(
  tx: OrganizzeTransactionRow,
  pluggy: QueuePluggyTransaction,
  accounts: OrganizzeAccount[],
  cards: OrganizzeCreditCard[],
  categories: OrganizzeCategory[],
): MatchCandidate {
  const date = tx.date.slice(0, 10)
  return {
    organizzeTransactionId: tx.id,
    description: tx.description,
    date,
    amountCents: tx.amount_cents,
    paid: tx.paid,
    recurring: tx.recurring,
    accountId: tx.account_id,
    accountName:
      accounts.find((account) => account.id === tx.account_id)?.name ?? null,
    creditCardId: tx.credit_card_id,
    creditCardName:
      cards.find((card) => card.id === tx.credit_card_id)?.name ?? null,
    creditCardInvoiceId: tx.credit_card_invoice_id,
    categoryId: tx.category_id,
    categoryName:
      categories.find((category) => category.id === tx.category_id)?.name ??
      null,
    installment: tx.installment > 0 ? tx.installment : null,
    totalInstallments:
      tx.total_installments > 0 ? tx.total_installments : null,
    score: 0,
    amountDiffCents: Math.abs(
      Math.abs(tx.amount_cents) - Math.abs(pluggy.organizzeAmountCents),
    ),
    daysDiff: Math.abs(signedDaysBetween(pluggy.date.slice(0, 10), date)),
  }
}

function signedDaysBetween(fromIso: string, toIso: string): number {
  const from = Date.UTC(
    Number(fromIso.slice(0, 4)),
    Number(fromIso.slice(5, 7)) - 1,
    Number(fromIso.slice(8, 10)),
  )
  const to = Date.UTC(
    Number(toIso.slice(0, 4)),
    Number(toIso.slice(5, 7)) - 1,
    Number(toIso.slice(8, 10)),
  )
  return Math.round((to - from) / 86_400_000)
}

const WEEKDAY_NAMES = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const

/** Nearby dates use weekday / hoje; farther ones use a compact or full date. */
function formatSmartDate(isoDate: string, relativeTo = todayIsoDate()): string {
  const diff = signedDaysBetween(relativeTo, isoDate)
  if (diff === 0) {
    return 'hoje'
  }
  if (diff === -1) {
    return 'ontem'
  }
  if (diff === 1) {
    return 'amanhã'
  }
  if (Math.abs(diff) <= 6) {
    const weekday = new Date(
      Date.UTC(
        Number(isoDate.slice(0, 4)),
        Number(isoDate.slice(5, 7)) - 1,
        Number(isoDate.slice(8, 10)),
      ),
    ).getUTCDay()
    return WEEKDAY_NAMES[weekday] ?? formatDateBR(isoDate)
  }

  const year = Number(isoDate.slice(0, 4))
  const relativeYear = Number(relativeTo.slice(0, 4))
  if (year === relativeYear) {
    return `${isoDate.slice(8, 10)}/${isoDate.slice(5, 7)}`
  }
  return formatDateBR(isoDate)
}

function candidateDestination(candidate: MatchCandidate): string | null {
  if (candidate.creditCardName) {
    return candidate.creditCardName
  }
  if (candidate.accountName) {
    return candidate.accountName
  }
  return null
}

function formatPluggyAccountLabel(pluggy: {
  accountName: string
  accountNumberLast4?: string | null
  accountOwner?: string | null
  accountNickname?: string | null
}): string {
  const parts = [pluggy.accountNickname?.trim() || pluggy.accountName]
  if (pluggy.accountNumberLast4) {
    parts.push(`final ${pluggy.accountNumberLast4}`)
  } else if (!pluggy.accountNickname?.trim() && pluggy.accountOwner) {
    const firstName = pluggy.accountOwner.trim().split(/\s+/)[0]
    if (firstName) {
      parts.push(firstName)
    }
  }
  return parts.join(' · ')
}

/** Group filter by Organizze destination (bank/card), not physical card last4. */
function accountFilterKey(pluggy: QueuePluggyTransaction): string {
  return `${pluggy.mappedTargetType}|${pluggy.mappedOrganizzeTargetId}`
}

function organizzeDestinationLabel(
  pluggy: QueuePluggyTransaction,
  creditCards: OrganizzeCreditCard[],
  accounts: OrganizzeAccount[],
): string {
  if (pluggy.mappedTargetType === 'credit_card') {
    const card = creditCards.find(
      (entry) => entry.id === pluggy.mappedOrganizzeTargetId,
    )
    return card?.name ?? `Cartão #${pluggy.mappedOrganizzeTargetId}`
  }
  const account = accounts.find(
    (entry) => entry.id === pluggy.mappedOrganizzeTargetId,
  )
  return account?.name ?? `Conta #${pluggy.mappedOrganizzeTargetId}`
}

function formatMonthTitle(yearMonth: string): string {
  const [year, month] = yearMonth.split('-').map(Number)
  if (!year || !month) {
    return yearMonth
  }
  const monthName = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(
    'pt-BR',
    {
      month: 'long',
      timeZone: 'UTC',
    },
  )
  return `${monthName.charAt(0).toUpperCase()}${monthName.slice(1)} ${year}`
}

function sortInvoicesDesc(invoices: OrganizzeInvoice[]): OrganizzeInvoice[] {
  return [...invoices].sort((a, b) => b.date.localeCompare(a.date))
}

/** Prefer invoice covering the tx date; else today; else newest open; else newest. */
function pickCurrentInvoice(
  invoices: OrganizzeInvoice[],
  referenceDate: string,
): OrganizzeInvoice | null {
  if (invoices.length === 0) {
    return null
  }
  const sorted = sortInvoicesDesc(invoices)
  const coveringRef = sorted.find(
    (invoice) =>
      invoice.starting_date <= referenceDate &&
      referenceDate <= invoice.closing_date,
  )
  if (coveringRef) {
    return coveringRef
  }
  const today = new Date().toISOString().slice(0, 10)
  const coveringToday = sorted.find(
    (invoice) =>
      invoice.starting_date <= today && today <= invoice.closing_date,
  )
  if (coveringToday) {
    return coveringToday
  }
  const open = sorted.find((invoice) => invoice.closing_date >= today)
  if (open) {
    return open
  }
  return sorted[0] ?? null
}

function kindLabel(kind: ReconciliationKind): string {
  if (kind === 'credit_purchase') return 'Cartão'
  if (kind === 'invoice_payment_candidate') return 'Pagamento fatura'
  if (kind === 'same_person_transfer') return 'Transferência'
  return 'Conta'
}

function doneDecisionLabel(decision: DoneDecision): string {
  if (decision === 'IMPORTED') return 'Importado'
  if (decision === 'INVOICE_PAYMENT') return 'Fatura'
  return 'Vinculado'
}

function organizzeTargetTypeLabel(
  targetType: 'account' | 'credit_card' | null | undefined,
): string | null {
  if (targetType === 'credit_card') return 'Cartão'
  if (targetType === 'account') return 'Conta'
  return null
}

function installmentLabel(tx: QueuePluggyTransaction): string | null {
  const total = tx.totalInstallments ?? 0
  const current = tx.installmentNumber ?? 0
  if (total > 1 && current > 0) {
    return `Parcela ${current}/${total}`
  }
  if (total > 1) {
    return `Parcelado em ${total}x`
  }
  return null
}

/** Parcelas restantes a criar no Organizze a partir da parcela OF atual. */
function remainingInstallments(
  installmentNumber: number | null | undefined,
  totalInstallments: number | null | undefined,
): number {
  const total = totalInstallments ?? 0
  if (total <= 1) {
    return Math.max(total, 0)
  }
  const current =
    installmentNumber != null && installmentNumber >= 1 ? installmentNumber : 1
  if (current > total) {
    return 1
  }
  return total - current + 1
}

const MAX_MANUAL_INSTALLMENTS = 48

type CreateInstallmentsForm = {
  enabled: boolean
  current: string
  total: string
}

function initialInstallmentsForm(
  pluggy: QueuePluggyTransaction,
): CreateInstallmentsForm {
  const total = pluggy.totalInstallments ?? 0
  return {
    enabled: total > 1,
    current: String(pluggy.installmentNumber ?? 1),
    total: total > 1 ? String(total) : '2',
  }
}

/** Installments to send on create; null when the typed values are invalid. */
function resolveInstallmentsForm(
  form: CreateInstallmentsForm,
): { installmentNumber: number; totalInstallments: number } | null {
  if (!form.enabled) {
    return { installmentNumber: 1, totalInstallments: 1 }
  }
  const current = Number(form.current)
  const total = Number(form.total)
  if (
    !Number.isInteger(current) ||
    !Number.isInteger(total) ||
    total < 2 ||
    total > MAX_MANUAL_INSTALLMENTS ||
    current < 1 ||
    current > total
  ) {
    return null
  }
  return { installmentNumber: current, totalInstallments: total }
}

function isInstallmentSeriesCreate(pluggy: QueuePluggyTransaction): boolean {
  return (
    pluggy.kind === 'credit_purchase' &&
    remainingInstallments(pluggy.installmentNumber, pluggy.totalInstallments) >
      1
  )
}

function kindClass(kind: ReconciliationKind): string {
  if (kind === 'credit_purchase') return 'kind-credit'
  if (kind === 'invoice_payment_candidate') return 'kind-invoice'
  if (kind === 'same_person_transfer') return 'kind-transfer'
  return 'kind-bank'
}

function isInvoicePaymentItem(pluggy: QueuePluggyTransaction): boolean {
  return pluggy.kind === 'invoice_payment_candidate'
}

function suggestInvoicePaymentAccountId(
  cardId: string,
  pluggy: QueuePluggyTransaction,
  creditCards: OrganizzeCreditCard[],
  accounts: OrganizzeAccount[],
): string {
  const active = accounts.filter((account) => !account.archived)
  const activeIds = new Set(active.map((account) => account.id))
  const card = creditCards.find((entry) => String(entry.id) === cardId)
  const cardDefault =
    typeof card?.payment_account_id === 'number'
      ? card.payment_account_id
      : null
  if (cardDefault != null && activeIds.has(cardDefault)) {
    return String(cardDefault)
  }
  if (
    pluggy.mappedTargetType === 'account' &&
    activeIds.has(pluggy.mappedOrganizzeTargetId)
  ) {
    return String(pluggy.mappedOrganizzeTargetId)
  }
  return active[0] ? String(active[0].id) : ''
}

function isSamePersonTransfer(pluggy: QueuePluggyTransaction): boolean {
  return pluggy.kind === 'same_person_transfer'
}

function formatTransferAccountHint(hint: TransferCounterpartHint): string {
  const nick = hint.accountNickname?.trim()
  if (nick) {
    return nick
  }
  const last4 = hint.accountNumberLast4
  return last4 ? `${hint.accountName} · final ${last4}` : hint.accountName
}

type Props = {
  apiFetch: ApiFetch
  onError: (message: string | null) => void
}

export function ReconciliationView({
  apiFetch,
  onError,
}: Props) {
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const isActive =
    location.pathname === ROUTES.reconcile ||
    location.pathname === '/' ||
    location.pathname === ''
  const wasActiveRef = useRef(isActive)

  const [yearMonth, setYearMonth] = useState(() =>
    resolveYearMonth(
      new URLSearchParams(window.location.search),
      currentYearMonth(),
    ),
  )
  const [queue, setQueue] = useState<ReconciliationQueueResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [filterAccountKey, setFilterAccountKey] = useState(
    () => readAccountParam(new URLSearchParams(window.location.search)) ?? '',
  )
  const [filterKind, setFilterKind] = useState<ReconciliationKindFilter>(
    () => readKindParam(new URLSearchParams(window.location.search)),
  )
  const [filterQuery, setFilterQuery] = useState(
    () => readQueryParam(new URLSearchParams(window.location.search)) ?? '',
  )
  const [searchOpen, setSearchOpen] = useState(() =>
    Boolean(readQueryParam(new URLSearchParams(window.location.search))),
  )
  const [action, setAction] = useState<ActionState | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [categories, setCategories] = useState<OrganizzeCategory[]>([])
  const [creditCards, setCreditCards] = useState<OrganizzeCreditCard[]>([])
  const [organizzeAccounts, setOrganizzeAccounts] = useState<
    OrganizzeAccount[]
  >([])
  const [invoicesByCard, setInvoicesByCard] = useState<
    Record<number, OrganizzeInvoice[]>
  >({})
  const [createItem, setCreateItem] = useState<ReconciliationQueueItem | null>(
    null,
  )
  const [cardLendItem, setCardLendItem] =
    useState<ReconciliationQueueItem | null>(null)
  const [searchItem, setSearchItem] = useState<ReconciliationQueueItem | null>(
    null,
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [searchRows, setSearchRows] = useState<OrganizzeTransactionRow[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchLinkAmountCents, setSearchLinkAmountCents] = useState<
    number | null
  >(null)
  const [searchAccountKey, setSearchAccountKey] = useState('')
  const [searchLinkAccountId, setSearchLinkAccountId] = useState('')
  const [searchKind, setSearchKind] = useState<'all' | 'account' | 'credit_card'>(
    'all',
  )
  const [searchCategoryId, setSearchCategoryId] = useState('')
  const [searchPaid, setSearchPaid] = useState<'all' | 'open' | 'paid'>('all')
  const [linkAmountInputs, setLinkAmountInputs] = useState<
    Record<string, number>
  >({})
  const [ignoredOpen, setIgnoredOpen] = useState(false)
  const [ignoredItems, setIgnoredItems] = useState<IgnoredItem[]>([])
  const [ignoredLoading, setIgnoredLoading] = useState(false)
  const [doneOpen, setDoneOpen] = useState(false)
  const [doneItems, setDoneItems] = useState<DoneItem[]>([])
  const [doneLoading, setDoneLoading] = useState(false)
  const [undoConfirmItem, setUndoConfirmItem] = useState<DoneItem | null>(null)
  const [ignoreConfirmItem, setIgnoreConfirmItem] =
    useState<ReconciliationQueueItem | null>(null)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [importDescription, setImportDescription] = useState('')
  const [importAmountCents, setImportAmountCents] = useState<number | null>(
    null,
  )
  const [importCategoryId, setImportCategoryId] = useState('')
  const [importTags, setImportTags] = useState<string[]>([])
  const [importInstallments, setImportInstallments] =
    useState<CreateInstallmentsForm>({
      enabled: false,
      current: '1',
      total: '2',
    })
  const [organizzeTags, setOrganizzeTags] = useState<TagOption[]>([])
  const [organizzeTagsLoaded, setOrganizzeTagsLoaded] = useState(false)
  const [invoiceCardId, setInvoiceCardId] = useState('')
  const [invoiceId, setInvoiceId] = useState('')
  const [invoicePaymentAccountId, setInvoicePaymentAccountId] = useState('')
  const [transferOtherAccountId, setTransferOtherAccountId] = useState('')

  const range = useMemo(() => monthBounds(yearMonth), [yearMonth])
  const ignoredInMonth = useMemo(
    () =>
      ignoredItems.filter((item) => {
        const date = item.snapshot?.date
        if (!date) {
          return true
        }
        return date >= range.from && date <= range.to
      }),
    [ignoredItems, range.from, range.to],
  )

  const accountFilterOptions = useMemo(() => {
    if (!queue) {
      return []
    }
    const labels = new Map<string, string>()
    for (const item of queue.items) {
      const key = accountFilterKey(item.pluggy)
      if (!labels.has(key)) {
        labels.set(
          key,
          organizzeDestinationLabel(
            item.pluggy,
            creditCards,
            organizzeAccounts,
          ),
        )
      }
    }
    return [...labels.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
  }, [queue, creditCards, organizzeAccounts])

  const searchDestinationOptions = useMemo(() => {
    const accounts = organizzeAccounts
      .filter((account) => !account.archived)
      .map((account) => ({
        value: `account|${account.id}`,
        label: account.name,
        hint: 'Conta',
      }))
    const cards = creditCards
      .filter((card) => !card.archived)
      .map((card) => ({
        value: `credit_card|${card.id}`,
        label: card.name,
        hint: 'Cartão',
      }))
    return [
      { value: '', label: 'Todas' },
      ...[...accounts, ...cards].sort((a, b) =>
        a.label.localeCompare(b.label, 'pt-BR'),
      ),
    ]
  }, [organizzeAccounts, creditCards])

  const searchLinkAccountOptions = useMemo(
    () =>
      organizzeAccounts
        .filter((account) => !account.archived)
        .map((account) => ({
          value: String(account.id),
          label: account.name,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')),
    [organizzeAccounts],
  )

  const filteredItems = useMemo(() => {
    if (!queue) {
      return []
    }
    const query = filterQuery.trim().toLowerCase()
    return queue.items.filter((item) => {
      if (
        filterAccountKey &&
        accountFilterKey(item.pluggy) !== filterAccountKey
      ) {
        return false
      }
      if (filterKind && item.pluggy.kind !== filterKind) {
        return false
      }
      if (query) {
        const haystack = [
          item.pluggy.description,
          item.pluggy.category ?? '',
          formatPluggyAccountLabel(item.pluggy),
        ]
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(query)) {
          return false
        }
      }
      return true
    })
  }, [queue, filterAccountKey, filterKind, filterQuery])

  const filtersActive =
    Boolean(filterAccountKey) || Boolean(filterKind) || Boolean(filterQuery.trim())
  const anyBusy = action !== null
  const toolbarBusy = loading || anyBusy
  const modalBusy =
    action?.kind === 'import' ||
    action?.kind === 'invoice' ||
    action?.kind === 'transfer' ||
    action?.kind === 'card-lend' ||
    (Boolean(searchItem) && action?.kind === 'link')

  const createSelectedInvoice = useMemo(() => {
    if (!createItem || createItem.pluggy.kind !== 'credit_purchase' || !invoiceId) {
      return null
    }
    const invoices =
      invoicesByCard[createItem.pluggy.mappedOrganizzeTargetId] ?? []
    return invoices.find((invoice) => String(invoice.id) === invoiceId) ?? null
  }, [createItem, invoiceId, invoicesByCard])

  const createOrganizzeDestination = useMemo(() => {
    if (!createItem) {
      return null
    }
    return organizzeDestinationLabel(
      createItem.pluggy,
      creditCards,
      organizzeAccounts,
    )
  }, [createItem, creditCards, organizzeAccounts])

  const transferAccountOptions = useMemo(() => {
    if (!createItem || !isSamePersonTransfer(createItem.pluggy)) {
      return []
    }
    const sourceId = createItem.pluggy.mappedOrganizzeTargetId
    return organizzeAccounts.filter(
      (account) => !account.archived && account.id !== sourceId,
    )
  }, [createItem, organizzeAccounts])

  const invoicePaymentAccountOptions = useMemo(
    () =>
      organizzeAccounts
        .filter((account) => !account.archived)
        .map((account) => ({
          value: String(account.id),
          label: account.name,
        })),
    [organizzeAccounts],
  )

  const createIsTransfer = Boolean(
    createItem && isSamePersonTransfer(createItem.pluggy),
  )

  const createIsInvoicePayment = Boolean(
    createItem && isInvoicePaymentItem(createItem.pluggy),
  )

  const createIsCardPurchase = createItem?.pluggy.kind === 'credit_purchase'
  const createInstallments = createIsCardPurchase
    ? resolveInstallmentsForm(importInstallments)
    : null
  const createSeriesRemaining = createInstallments
    ? remainingInstallments(
        createInstallments.installmentNumber,
        createInstallments.totalInstallments,
      )
    : 0
  const createIsInstallmentSeries =
    createIsCardPurchase && createSeriesRemaining > 1

  const loadQueue = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        onError(null)
        setLoading(true)
        setStatusMessage('Carregando fila de conciliação…')
      }
      try {
        const [queueData, cats, cards, accounts, ignored, done] =
          await Promise.all([
          apiFetch<ReconciliationQueueResponse>(
            `/api/reconciliation/queue?from=${range.from}&to=${range.to}`,
          ),
          apiFetch<OrganizzeCategory[]>('/api/organizze/categories'),
          apiFetch<OrganizzeCreditCard[]>('/api/organizze/credit-cards'),
          apiFetch<OrganizzeAccount[]>('/api/organizze/accounts'),
          apiFetch<{ items: IgnoredItem[] }>('/api/reconciliation/ignored'),
          apiFetch<{ items: DoneItem[] }>(
            `/api/reconciliation/done?from=${range.from}&to=${range.to}`,
          ),
        ])
        setQueue(queueData)
        setCategories(cats)
        setCreditCards(cards)
        setOrganizzeAccounts(accounts)
        setIgnoredItems(ignored.items)
        setDoneItems(done.items)
        if (!options?.silent) {
          setStatusMessage(
            queueData.items.length === 0
              ? 'Nada pendente neste mês.'
              : `${queueData.items.length} item(ns) na fila.`,
          )
        }
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Erro ao carregar fila')
        if (!options?.silent) {
          setStatusMessage(null)
        }
        throw err
      } finally {
        if (!options?.silent) {
          setLoading(false)
        }
      }
    },
    [apiFetch, onError, range.from, range.to],
  )

  useEffect(() => {
    void loadQueue()
  }, [loadQueue])

  const syncReconcileUrl = useCallback(
    (
      patch: {
        month?: string
        account?: string | null
        kind?: ReconciliationKindFilter
        q?: string | null
      },
      mode: 'push' | 'replace',
    ) => {
      if (!isActive) {
        return
      }
      const nextMonth = patch.month ?? yearMonth
      const nextAccount =
        patch.account !== undefined ? patch.account : filterAccountKey || null
      const nextKind = patch.kind !== undefined ? patch.kind : filterKind
      const nextQuery =
        patch.q !== undefined ? patch.q : filterQuery.trim() || null
      setSearchParams(
        (current) => {
          const next = patchSearchParams(current, {
            month: monthParamForUrl(nextMonth, currentYearMonth()),
            account: nextAccount,
            kind: nextKind || null,
            q: nextQuery,
            section: null,
            tab: null,
          })
          return searchParamsEqual(current, next) ? current : next
        },
        { replace: mode === 'replace' },
      )
    },
    [
      isActive,
      yearMonth,
      filterAccountKey,
      filterKind,
      filterQuery,
      setSearchParams,
    ],
  )

  useEffect(() => {
    if (isActive && !wasActiveRef.current) {
      syncReconcileUrl({}, 'replace')
    }
    wasActiveRef.current = isActive
  }, [isActive, syncReconcileUrl])

  useEffect(() => {
    if (!isActive) {
      return
    }
    const nextMonth = resolveYearMonth(searchParams, currentYearMonth())
    setYearMonth((current) => (current === nextMonth ? current : nextMonth))
    setFilterAccountKey(readAccountParam(searchParams) ?? '')
    setFilterKind(readKindParam(searchParams))
    const q = readQueryParam(searchParams) ?? ''
    setFilterQuery(q)
    setSearchOpen(Boolean(q))
  }, [searchParams, isActive])

  const changeYearMonth = useCallback(
    (next: string) => {
      setYearMonth(next)
      setFilterAccountKey('')
      setFilterKind('')
      setFilterQuery('')
      setSearchOpen(false)
      syncReconcileUrl(
        { month: next, account: null, kind: '', q: null },
        'push',
      )
    },
    [syncReconcileUrl],
  )

  useEffect(() => {
    if (!isActive) {
      return
    }
    const desiredQ = filterQuery.trim() || null
    const urlQ = readQueryParam(searchParams)
    if (desiredQ === urlQ || (desiredQ == null && urlQ == null)) {
      return
    }
    const handle = window.setTimeout(() => {
      syncReconcileUrl({ q: desiredQ }, 'replace')
    }, 250)
    return () => window.clearTimeout(handle)
  }, [filterQuery, syncReconcileUrl, isActive, searchParams])

  const loadIgnored = useCallback(async () => {
    setIgnoredLoading(true)
    try {
      const data = await apiFetch<{ items: IgnoredItem[] }>(
        '/api/reconciliation/ignored',
      )
      setIgnoredItems(data.items)
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erro ao carregar ignorados')
    } finally {
      setIgnoredLoading(false)
    }
  }, [apiFetch, onError])

  const openIgnored = useCallback(() => {
    setIgnoredOpen(true)
    void loadIgnored()
  }, [loadIgnored])

  const loadDone = useCallback(async () => {
    setDoneLoading(true)
    try {
      const data = await apiFetch<{ items: DoneItem[] }>(
        `/api/reconciliation/done?from=${range.from}&to=${range.to}`,
      )
      setDoneItems(data.items)
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Erro ao carregar vinculados',
      )
    } finally {
      setDoneLoading(false)
    }
  }, [apiFetch, onError, range.from, range.to])

  const openDone = useCallback(() => {
    setDoneOpen(true)
    void loadDone()
  }, [loadDone])

  const restoreIgnored = useCallback(
    async (pluggyTransactionId: string) => {
      setRestoringId(pluggyTransactionId)
      onError(null)
      try {
        await apiFetch(`/api/reconciliation/ignored/${pluggyTransactionId}`, {
          method: 'DELETE',
        })
        setIgnoredItems((current) =>
          current.filter(
            (item) => item.pluggyTransactionId !== pluggyTransactionId,
          ),
        )
        setStatusMessage('Ignorar desfeito — item voltou para a fila.')
        await loadQueue({ silent: true })
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Erro ao restaurar')
      } finally {
        setRestoringId(null)
      }
    },
    [apiFetch, onError, loadQueue],
  )

  const undoDone = useCallback(
    async (item: DoneItem) => {
      setRestoringId(item.pluggyTransactionId)
      onError(null)
      try {
        await apiFetch(
          `/api/reconciliation/done/${item.pluggyTransactionId}?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
          { method: 'DELETE' },
        )
        setDoneItems((current) =>
          current.filter(
            (entry) => entry.pluggyTransactionId !== item.pluggyTransactionId,
          ),
        )
        setUndoConfirmItem(null)
        setStatusMessage(
          item.decision === 'LINKED'
            ? 'Vínculo desfeito — item voltou para a fila.'
            : 'Conciliação desfeita — item voltou para a fila.',
        )
        await loadQueue({ silent: true })
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Erro ao desfazer')
      } finally {
        setRestoringId(null)
      }
    },
    [apiFetch, onError, loadQueue, range.from, range.to],
  )

  const loadInvoices = useCallback(
    async (creditCardId: number): Promise<OrganizzeInvoice[]> => {
      const cached = invoicesByCard[creditCardId]
      if (cached) {
        return cached
      }
      try {
        const invoices = sortInvoicesDesc(
          await apiFetch<OrganizzeInvoice[]>(
            `/api/organizze/credit-cards/${creditCardId}/invoices`,
          ),
        )
        setInvoicesByCard((prev) => ({ ...prev, [creditCardId]: invoices }))
        return invoices
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Erro ao carregar faturas')
        return []
      }
    },
    [apiFetch, invoicesByCard, onError],
  )

  const linkAmountForItem = useCallback(
    (item: ReconciliationQueueItem) =>
      linkAmountInputs[item.pluggy.id] ?? item.pluggy.organizzeAmountCents,
    [linkAmountInputs],
  )

  const setLinkAmountForItem = (pluggyId: string, cents: number | null) => {
    setLinkAmountInputs((prev) => ({
      ...prev,
      [pluggyId]: cents ?? 0,
    }))
  }

  const openInvoicePaymentModal = (item: ReconciliationQueueItem) => {
    setCreateItem(item)
    setImportDescription(item.pluggy.description)
    setImportAmountCents(item.pluggy.organizzeAmountCents)
    setImportCategoryId('')
    setInvoiceCardId('')
    setInvoiceId('')
    setInvoicePaymentAccountId(
      suggestInvoicePaymentAccountId(
        '',
        item.pluggy,
        creditCards,
        organizzeAccounts,
      ),
    )
    setTransferOtherAccountId('')
    onError(null)

    const referenceDate = item.pluggy.date
    const targetAmount = Math.abs(item.pluggy.organizzeAmountCents)
    const pluggyId = item.pluggy.id

    void (async () => {
      let bestCardId: number | null = null
      let bestInvoiceId: number | null = null

      const cardInvoices = await Promise.all(
        creditCards.map(async (card) => ({
          cardId: card.id,
          invoices: await loadInvoices(card.id),
        })),
      )
      const picked = pickInvoiceForPayment(
        cardInvoices,
        referenceDate,
        targetAmount,
      )
      if (picked) {
        bestCardId = picked.cardId
        bestInvoiceId = picked.invoiceId
      }

      if (bestCardId == null && creditCards.length === 1) {
        const card = creditCards[0]
        const invoices = await loadInvoices(card.id)
        const picked = pickCurrentInvoice(invoices, referenceDate)
        bestCardId = card.id
        bestInvoiceId = picked?.id ?? null
      }

      if (bestCardId == null) {
        return
      }

      setCreateItem((current) => {
        if (!current || current.pluggy.id !== pluggyId) {
          return current
        }
        const cardId = String(bestCardId)
        setInvoiceCardId(cardId)
        if (bestInvoiceId != null) {
          setInvoiceId(String(bestInvoiceId))
        }
        setInvoicePaymentAccountId(
          suggestInvoicePaymentAccountId(
            cardId,
            current.pluggy,
            creditCards,
            organizzeAccounts,
          ),
        )
        return current
      })
    })()
  }

  const ensureOrganizzeTagsLoaded = useCallback(async () => {
    if (organizzeTagsLoaded) {
      return
    }
    try {
      const tags = await apiFetch<TagOption[]>('/api/organizze/tags')
      setOrganizzeTags(tags)
      setOrganizzeTagsLoaded(true)
    } catch {
      // Suggestions are optional; create-by-name still works.
      setOrganizzeTagsLoaded(true)
    }
  }, [apiFetch, organizzeTagsLoaded])

  const applyHistoryDefaults = (
    item: ReconciliationQueueItem,
    useSuggestedDescription: boolean,
  ) => {
    const hint = item.historySuggestion
    if (!hint) {
      setImportCategoryId('')
      setImportTags([])
      return
    }
    setImportCategoryId(
      hint.categoryId != null ? String(hint.categoryId) : '',
    )
    setImportTags(hint.tags)
    if (
      useSuggestedDescription &&
      hint.suggestedOrganizzeDescription &&
      !isSamePersonTransfer(item.pluggy)
    ) {
      setImportDescription(hint.suggestedOrganizzeDescription)
    }
  }

  /** `fromSuggestion`: "Criar assim" keeps the suggested Organizze description;
   * plain "Criar lançamento" starts from the bank description. */
  const openCreateModal = (
    item: ReconciliationQueueItem,
    fromSuggestion: boolean,
  ) => {
    if (isInvoicePaymentItem(item.pluggy)) {
      openInvoicePaymentModal(item)
      return
    }
    setCreateItem(item)
    setImportDescription(
      isSamePersonTransfer(item.pluggy)
        ? item.pluggy.description || 'Transferência entre contas'
        : item.pluggy.description,
    )
    setImportAmountCents(
      isSamePersonTransfer(item.pluggy)
        ? Math.abs(item.pluggy.organizzeAmountCents)
        : item.pluggy.organizzeAmountCents,
    )
    applyHistoryDefaults(item, fromSuggestion)
    setImportInstallments(initialInstallmentsForm(item.pluggy))
    setInvoiceCardId('')
    setInvoiceId('')
    setInvoicePaymentAccountId(
      suggestInvoicePaymentAccountId(
        '',
        item.pluggy,
        creditCards,
        organizzeAccounts,
      ),
    )
    setTransferOtherAccountId(
      item.pluggy.transferCounterpart
        ? String(item.pluggy.transferCounterpart.mappedOrganizzeTargetId)
        : '',
    )
    onError(null)
    void ensureOrganizzeTagsLoaded()
    if (item.pluggy.kind === 'credit_purchase') {
      const cardId = item.pluggy.mappedOrganizzeTargetId
      const pluggyId = item.pluggy.id
      const referenceDate = item.pluggy.date
      void loadInvoices(cardId).then((invoices) => {
        setCreateItem((current) => {
          if (!current || current.pluggy.id !== pluggyId) {
            return current
          }
          const picked = pickCurrentInvoice(invoices, referenceDate)
          if (picked) {
            setInvoiceId(String(picked.id))
          }
          return current
        })
      })
    }
  }

  const closeCreateModal = () => {
    if (modalBusy) {
      return
    }
    setCreateItem(null)
  }

  const openSearchModal = (item: ReconciliationQueueItem) => {
    setSearchItem(item)
    setSearchQuery('')
    setSearchLinkAmountCents(linkAmountForItem(item))
    setSearchAccountKey(accountFilterKey(item.pluggy))
    setSearchLinkAccountId(
      item.pluggy.mappedTargetType === 'account'
        ? String(item.pluggy.mappedOrganizzeTargetId)
        : '',
    )
    setSearchKind(
      item.pluggy.mappedTargetType === 'credit_card' ? 'credit_card' : 'account',
    )
    setSearchCategoryId('')
    setSearchPaid('all')
    setSearchRows([])
    onError(null)
    const from = shiftIsoDate(item.pluggy.date.slice(0, 10), -90)
    const to = shiftIsoDate(item.pluggy.date.slice(0, 10), 90)
    setSearchLoading(true)
    void apiFetch<OrganizzeTransactionRow[]>(
      `/api/organizze/transactions?startDate=${encodeURIComponent(from)}&endDate=${encodeURIComponent(to)}`,
    )
      .then((rows) => {
        setSearchRows(rows)
      })
      .catch((err) => {
        onError(
          err instanceof Error
            ? err.message
            : 'Erro ao carregar lançamentos do Organizze',
        )
      })
      .finally(() => {
        setSearchLoading(false)
      })
  }

  const closeSearchModal = () => {
    if (modalBusy) {
      return
    }
    setSearchItem(null)
    setSearchRows([])
    setSearchQuery('')
    setSearchCategoryId('')
    setSearchPaid('all')
    setSearchKind('all')
    setSearchAccountKey('')
    setSearchLinkAccountId('')
  }

  const searchCandidates = useMemo(() => {
    if (!searchItem) {
      return [] as MatchCandidate[]
    }
    const q = searchQuery.trim().toLowerCase()
    const qParts = q.split(/\s+/).filter(Boolean)
    const categoryFilterId = searchCategoryId
      ? Number(searchCategoryId)
      : null
    const accountFilter = searchAccountKey
      ? (() => {
          const [type, idRaw] = searchAccountKey.split('|')
          const id = Number(idRaw)
          if (
            (type !== 'account' && type !== 'credit_card') ||
            !Number.isFinite(id)
          ) {
            return null
          }
          return { type, id } as const
        })()
      : null

    const scored = searchRows
      .filter((tx) => {
        if (notesAlreadyLinked(tx.notes)) {
          return false
        }
        if (accountFilter) {
          if (accountFilter.type === 'credit_card') {
            if (tx.credit_card_id !== accountFilter.id) {
              return false
            }
          } else if (tx.account_id !== accountFilter.id) {
            return false
          }
        }
        if (searchKind === 'account' && !tx.account_id) {
          return false
        }
        if (searchKind === 'credit_card' && !tx.credit_card_id) {
          return false
        }
        if (
          categoryFilterId !== null &&
          tx.category_id !== categoryFilterId
        ) {
          return false
        }
        if (searchPaid === 'open' && tx.paid) {
          return false
        }
        if (searchPaid === 'paid' && !tx.paid) {
          return false
        }
        return true
      })
      .map((tx) => {
        const candidate = toSearchCandidate(
          tx,
          searchItem.pluggy,
          organizzeAccounts,
          creditCards,
          categories,
        )
        const categoryName = candidate.categoryName ?? ''
        const destination = candidateDestination(candidate) ?? ''
        const kindLabel = tx.credit_card_id
          ? 'cartao cartão credit'
          : 'conta banco account'
        const paidLabel = tx.paid ? 'pago pago' : 'aberto em aberto unpaid'
        const amountText = (tx.amount_cents / 100).toFixed(2).replace('.', ',')
        const haystack =
          `${tx.description} ${categoryName} ${destination} ${kindLabel} ${paidLabel} ${tx.date} ${tx.id} ${amountText}`.toLowerCase()

        let textScore = 0
        if (qParts.length > 0) {
          const allMatch = qParts.every((part) => haystack.includes(part))
          if (!allMatch) {
            return null
          }
          // Prefer description hits over peripheral fields.
          const desc = tx.description.toLowerCase()
          const cat = categoryName.toLowerCase()
          textScore = qParts.reduce((score, part) => {
            if (desc.includes(part)) {
              return score
            }
            if (cat.includes(part)) {
              return score + 1
            }
            return score + 2
          }, 0)
        }

        return { candidate, textScore }
      })
      .filter(
        (
          entry,
        ): entry is { candidate: MatchCandidate; textScore: number } =>
          entry !== null,
      )

    return scored
      .sort((a, b) => {
        if (a.textScore !== b.textScore) {
          return a.textScore - b.textScore
        }
        if (a.candidate.daysDiff !== b.candidate.daysDiff) {
          return a.candidate.daysDiff - b.candidate.daysDiff
        }
        return a.candidate.amountDiffCents - b.candidate.amountDiffCents
      })
      .map((entry) => entry.candidate)
      .slice(0, 60)
  }, [
    searchItem,
    searchQuery,
    searchRows,
    searchAccountKey,
    searchKind,
    searchCategoryId,
    searchPaid,
    organizzeAccounts,
    creditCards,
    categories,
  ])

  const removeFromQueue = (...pluggyIds: string[]) => {
    const idSet = new Set(pluggyIds)
    setQueue((current) =>
      current
        ? {
            ...current,
            items: current.items.filter(
              (entry) => !idSet.has(entry.pluggy.id),
            ),
          }
        : current,
    )
  }

  const finishAction = async (
    pluggyIds: string | string[],
    successMessage: string,
  ) => {
    const ids = Array.isArray(pluggyIds) ? pluggyIds : [pluggyIds]
    removeFromQueue(...ids)
    setCreateItem(null)
    setCardLendItem(null)
    setSearchItem(null)
    setAction(null)
    setStatusMessage(successMessage)
  }

  const link = async (
    item: ReconciliationQueueItem,
    candidate: MatchCandidate,
    options?: { amountCents?: number; accountId?: number },
  ) => {
    const parcel =
      candidate.totalInstallments &&
      candidate.totalInstallments > 1 &&
      candidate.installment
        ? ` (parcela ${candidate.installment}/${candidate.totalInstallments})`
        : ''
    setAction({
      pluggyId: item.pluggy.id,
      kind: 'link',
      candidateId: candidate.organizzeTransactionId,
      phase: 'working',
      message: `Vinculando a “${candidate.description}”${parcel} no Organizze…`,
    })
    onError(null)
    const started = performance.now()
    try {
      await apiFetch(`/api/reconciliation/${item.pluggy.id}/link`, {
        method: 'POST',
        body: JSON.stringify({
          from: range.from,
          to: range.to,
          organizzeTransactionId: candidate.organizzeTransactionId,
          syncDate: true,
          ...(options?.amountCents !== undefined
            ? { amountCents: options.amountCents }
            : {}),
          ...(options?.accountId !== undefined
            ? { accountId: options.accountId }
            : {}),
        }),
      })
      console.info(
        `[perf] link ${item.pluggy.id} client ${Math.round(performance.now() - started)}ms`,
      )
      await finishAction(
        item.pluggy.id,
        `Vinculado a “${candidate.description}”.`,
      )
    } catch (err) {
      console.warn(
        `[perf] link ${item.pluggy.id} failed after ${Math.round(performance.now() - started)}ms`,
      )
      onError(err instanceof Error ? err.message : 'Erro ao vincular')
      setAction(null)
    }
  }

  const importTx = async (item: ReconciliationQueueItem) => {
    const amountCents = importAmountCents
    if (amountCents === null || amountCents === 0) {
      onError('Informe um valor válido para o Organizze')
      return
    }
    if (item.pluggy.kind === 'credit_purchase' && !invoiceId) {
      onError('Selecione a fatura do cartão')
      return
    }
    const installments =
      item.pluggy.kind === 'credit_purchase'
        ? resolveInstallmentsForm(importInstallments)
        : null
    if (item.pluggy.kind === 'credit_purchase' && !installments) {
      onError(
        `Parcelas inválidas: total entre 2 e ${MAX_MANUAL_INSTALLMENTS} e parcela atual até o total`,
      )
      return
    }
    setAction({
      pluggyId: item.pluggy.id,
      kind: 'import',
      candidateId: null,
      phase: 'working',
      message: 'Criando lançamento no Organizze…',
    })
    onError(null)
    const started = performance.now()
    try {
      const body: Record<string, string | number | boolean> = {
        from: range.from,
        to: range.to,
        description: importDescription.trim() || item.pluggy.description,
        paid: true,
        amountCents,
      }
      if (importCategoryId) {
        body.categoryId = Number(importCategoryId)
      }

      if (item.pluggy.kind === 'credit_purchase') {
        body.creditCardId = item.pluggy.mappedOrganizzeTargetId
        body.creditCardInvoiceId = Number(invoiceId)
        if (installments) {
          body.installmentNumber = installments.installmentNumber
          body.totalInstallments = installments.totalInstallments
        }
      }

      await apiFetch(`/api/reconciliation/${item.pluggy.id}/import`, {
        method: 'POST',
        body: JSON.stringify({
          ...body,
          ...(importTags.length > 0 ? { tags: importTags } : {}),
        }),
      })
      console.info(
        `[perf] import ${item.pluggy.id} client ${Math.round(performance.now() - started)}ms`,
      )
      await finishAction(item.pluggy.id, 'Lançamento criado no Organizze.')
    } catch (err) {
      console.warn(
        `[perf] import ${item.pluggy.id} failed after ${Math.round(performance.now() - started)}ms`,
      )
      onError(err instanceof Error ? err.message : 'Erro ao criar lançamento')
      setAction(null)
    }
  }

  const payInvoice = async (item: ReconciliationQueueItem) => {
    if (!invoiceCardId || !invoiceId) {
      onError('Selecione cartão e fatura')
      return
    }
    if (!invoicePaymentAccountId) {
      onError('Selecione a conta que desconta o saldo')
      return
    }
    setAction({
      pluggyId: item.pluggy.id,
      kind: 'invoice',
      candidateId: null,
      phase: 'working',
      message: 'Registrando pagamento de fatura no Organizze…',
    })
    onError(null)
    try {
      await apiFetch(`/api/reconciliation/${item.pluggy.id}/invoice-payment`, {
        method: 'POST',
        body: JSON.stringify({
          from: range.from,
          to: range.to,
          creditCardId: Number(invoiceCardId),
          invoiceId: Number(invoiceId),
          accountId: Number(invoicePaymentAccountId),
        }),
      })
      await finishAction(
        item.pluggy.id,
        'Pagamento de fatura registrado no Organizze.',
      )
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erro no pagamento de fatura')
      setAction(null)
    }
  }

  const transferTx = async (item: ReconciliationQueueItem) => {
    const amountCents =
      importAmountCents === null ? null : Math.abs(importAmountCents)
    if (amountCents === null || amountCents <= 0) {
      onError('Informe um valor válido para a transferência')
      return
    }
    if (!transferOtherAccountId) {
      onError('Selecione a outra conta da transferência')
      return
    }
    const otherAccountId = Number(transferOtherAccountId)
    const counterpart = item.pluggy.transferCounterpart
    const useCounterpart =
      counterpart &&
      counterpart.mappedOrganizzeTargetId === otherAccountId
        ? counterpart.pluggyId
        : undefined
    const otherName =
      organizzeAccounts.find((account) => account.id === otherAccountId)
        ?.name ?? 'conta destino'
    const sourceName =
      createOrganizzeDestination ?? formatPluggyAccountLabel(item.pluggy)
    const fromLabel =
      item.pluggy.organizzeAmountCents < 0 ? sourceName : otherName
    const toLabel =
      item.pluggy.organizzeAmountCents < 0 ? otherName : sourceName

    setAction({
      pluggyId: item.pluggy.id,
      kind: 'transfer',
      candidateId: null,
      phase: 'working',
      message: useCounterpart
        ? `Registrando transferência e mesclando os 2 lados Open Finance…`
        : `Registrando transferência ${fromLabel} → ${toLabel}…`,
    })
    onError(null)
    const started = performance.now()
    try {
      const result = await apiFetch<{
        counterpartPluggyId: string | null
      }>(`/api/reconciliation/${item.pluggy.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          from: range.from,
          to: range.to,
          otherAccountId,
          description:
            importDescription.trim() ||
            item.pluggy.description ||
            'Transferência entre contas',
          amountCents,
          ...(useCounterpart
            ? { counterpartPluggyId: useCounterpart }
            : {}),
        }),
      })
      console.info(
        `[perf] transfer ${item.pluggy.id} client ${Math.round(performance.now() - started)}ms`,
      )
      const removedIds = [item.pluggy.id]
      if (result.counterpartPluggyId) {
        removedIds.push(result.counterpartPluggyId)
      }
      await finishAction(
        removedIds,
        useCounterpart
          ? `Transferência criada e os 2 registros Open Finance foram mesclados.`
          : `Transferência ${fromLabel} → ${toLabel} criada no Organizze.`,
      )
    } catch (err) {
      console.warn(
        `[perf] transfer ${item.pluggy.id} failed after ${Math.round(performance.now() - started)}ms`,
      )
      onError(
        err instanceof Error ? err.message : 'Erro ao criar transferência',
      )
      setAction(null)
    }
  }

  const ignore = async (item: ReconciliationQueueItem) => {
    setAction({
      pluggyId: item.pluggy.id,
      kind: 'ignore',
      candidateId: null,
      phase: 'working',
      message: 'Ignorando transação…',
    })
    onError(null)
    try {
      await apiFetch(`/api/reconciliation/${item.pluggy.id}/ignore`, {
        method: 'POST',
        body: JSON.stringify({ from: range.from, to: range.to }),
      })
      setIgnoreConfirmItem(null)
      await finishAction(item.pluggy.id, 'Transação ignorada.')
      void loadIgnored()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erro ao ignorar')
      setAction(null)
    }
  }

  const submitCardLend = async (
    item: ReconciliationQueueItem,
    payload: {
      creditCardId: number
      creditCardInvoiceId: number
      description: string
      myAmountCents: number
      myCategoryId: number | null
      peopleCategoryId: number
      receiveAccountId: number
      receiveCategoryId: number
      receiveDate: string
      people: Array<{ name: string; amountCents: number }>
    },
  ) => {
    setAction({
      pluggyId: item.pluggy.id,
      kind: 'card-lend',
      candidateId: null,
      phase: 'working',
      message: 'Criando rateio no Organizze…',
    })
    onError(null)
    try {
      await apiFetch(`/api/reconciliation/${item.pluggy.id}/card-lend`, {
        method: 'POST',
        body: JSON.stringify({
          from: range.from,
          to: range.to,
          ...payload,
        }),
      })
      await finishAction(
        item.pluggy.id,
        `Rateio criado: ${payload.people.length} pessoa(s) + sua parte.`,
      )
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Erro ao criar rateio do cartão',
      )
      setAction(null)
    }
  }

  return (
    <section className="settings recon-view">
      <PullToRefresh
        onRefresh={() => loadQueue()}
        disabled={toolbarBusy}
      >
      <div className="hero-panel recon-hero">
        <div className="recon-hero-top">
          <div className="recon-hero-copy">
            <h1>
              Fila de <em>conciliação</em>
            </h1>
            <p>
              Compare Open Finance com o Organizze. <strong>Vincular</strong>{' '}
              marca um lançamento existente como pago;{' '}
              <strong>Importar</strong> cria um novo.
            </p>
          </div>
          <div className="recon-hero-actions">
            <button
              type="button"
              className="reports-refresh"
              disabled={toolbarBusy}
              title="Recarrega a fila com os dados já disponíveis"
              onClick={() => void loadQueue()}
            >
              {loading ? 'Atualizando…' : 'Atualizar'}
            </button>
            <a
              className="recon-sync-link"
              href="https://meu.pluggy.ai/connections/"
              target="_blank"
              rel="noreferrer"
              title="Abre o MeuPluggy no navegador"
            >
              MeuPluggy
            </a>
          </div>
        </div>
        <MonthNavigator
          value={yearMonth}
          disabled={toolbarBusy}
          className="recon-month"
          arrowClassName="recon-month-arrow"
          labelClassName="recon-month-label"
          ariaLabel="Mês da conciliação"
          onChange={changeYearMonth}
        />
      </div>

      {statusMessage || loading || action ? (
        <div
          className={`status-banner ${loading || action ? 'busy' : ''}`}
          role="status"
          aria-live="polite"
        >
          {loading || action ? <span className="spinner" aria-hidden /> : null}
          <span>{action?.message ?? statusMessage}</span>
        </div>
      ) : null}

      {doneItems.length > 0 || ignoredInMonth.length > 0 ? (
        <div
          className="recon-history"
          aria-label={`Histórico de ${formatMonthTitle(yearMonth)}`}
        >
          <span className="recon-history-label">Neste mês</span>
          <div className="recon-history-actions">
            {doneItems.length > 0 ? (
              <button
                type="button"
                className="recon-history-chip"
                disabled={toolbarBusy}
                onClick={openDone}
              >
                <strong>{doneItems.length}</strong>
                conciliado{doneItems.length === 1 ? '' : 's'}
              </button>
            ) : null}
            {ignoredInMonth.length > 0 ? (
              <button
                type="button"
                className="recon-history-chip is-muted"
                disabled={toolbarBusy}
                onClick={openIgnored}
              >
                <strong>{ignoredInMonth.length}</strong>
                ignorado{ignoredInMonth.length === 1 ? '' : 's'}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {queue?.unmappedPluggyAccounts.length ? (
        <div className="warning-banner">
          {queue.unmappedPluggyAccounts.length} conta(s) Pluggy sem mapeamento.
          Configure em Configurações para entrar na fila.
        </div>
      ) : null}

      {loading && !queue ? (
        <article className="panel settings-panel">
          <div className="empty loading-empty">
            <span className="spinner lg" aria-hidden />
            <strong>Carregando conciliação</strong>
            <p>Isso pode levar alguns segundos (Pluggy + Organizze).</p>
          </div>
        </article>
      ) : !queue ? (
        <article className="panel settings-panel">
          <div className="empty">
            <strong>Nenhuma fila carregada</strong>
            <p>Escolha o mês e clique em Atualizar fila.</p>
          </div>
        </article>
      ) : queue.items.length === 0 ? (
        <article className="panel settings-panel">
          <div className="empty">
            <strong>Fila vazia</strong>
            <p>
              Nada pendente em {formatMonthTitle(yearMonth)}. Mapeie contas se
              ainda não mapeou.
            </p>
          </div>
        </article>
      ) : (
        <>
          <div className="recon-filters" aria-label="Filtros da fila">
            <div className="recon-filters-pill">
              <FilterDropdown
                label="Conta"
                value={filterAccountKey}
                options={accountFilterOptions}
                disabled={toolbarBusy}
                searchable
                searchPlaceholder="Buscar conta (ex.: XP)…"
                minWidth={280}
                onChange={(next) => {
                  setFilterAccountKey(next)
                  syncReconcileUrl({ account: next || null }, 'push')
                }}
              />
              <FilterDropdown
                label="Tipo"
                value={filterKind}
                options={[
                  { value: 'bank', label: 'Conta' },
                  { value: 'credit_purchase', label: 'Cartão' },
                  { value: 'invoice_payment_candidate', label: 'Fatura' },
                  { value: 'same_person_transfer', label: 'Transferência' },
                ]}
                disabled={toolbarBusy}
                minWidth={180}
                onChange={(next) => {
                  const kind = next as ReconciliationKindFilter
                  setFilterKind(kind)
                  syncReconcileUrl({ kind }, 'push')
                }}
              />
            </div>
            <button
              type="button"
              className={`recon-filter-search-btn${searchOpen || filterQuery ? ' is-active' : ''}`}
              aria-label="Buscar na fila"
              aria-pressed={searchOpen}
              disabled={toolbarBusy}
              onClick={() => setSearchOpen((open) => !open)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="11"
                  cy="11"
                  r="6.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <path
                  d="M16.2 16.2L20 20"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>

          {searchOpen ? (
            <div className="recon-filter-search">
              <input
                type="search"
                value={filterQuery}
                disabled={toolbarBusy}
                placeholder="Buscar descrição, categoria, conta…"
                autoFocus
                onChange={(event) => setFilterQuery(event.target.value)}
              />
              {filterQuery ? (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setFilterQuery('')}
                >
                  Limpar
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="recon-filter-meta">
            <span>
              {filtersActive
                ? `${filteredItems.length} de ${queue.items.length} lançamento${queue.items.length === 1 ? '' : 's'}`
                : `${queue.items.length} lançamento${queue.items.length === 1 ? '' : 's'} na fila`}
            </span>
            {filtersActive ? (
              <button
                type="button"
                className="warning-link"
                disabled={toolbarBusy}
                onClick={() => {
                  setFilterAccountKey('')
                  setFilterKind('')
                  setFilterQuery('')
                  setSearchOpen(false)
                  syncReconcileUrl(
                    { account: null, kind: '', q: null },
                    'push',
                  )
                }}
              >
                Limpar filtros
              </button>
            ) : null}
          </div>

          {filteredItems.length === 0 ? (
            <article className="panel settings-panel">
              <div className="empty">
                <strong>Nenhum lançamento com esses filtros</strong>
                <p>Ajuste Conta, Tipo ou a busca para ver a fila.</p>
              </div>
            </article>
          ) : (
        <ul className={`recon-list ${anyBusy && !createItem && !searchItem ? 'is-busy' : ''}`}>
          {filteredItems.map((item) => {
            const cardAction =
              action?.pluggyId === item.pluggy.id &&
              action.kind !== 'import' &&
              action.kind !== 'invoice' &&
              action.kind !== 'transfer'
                ? action
                : null
            const busy = cardAction !== null
            const invoicePayment = isInvoicePaymentItem(item.pluggy)
            return (
              <li
                key={item.pluggy.id}
                className={`recon-card ${busy ? 'is-acting' : ''}${invoicePayment ? ' is-invoice-payment' : ''}`}
              >
                {cardAction ? (
                  <div className="recon-card-overlay" role="status">
                    <span className="spinner lg" aria-hidden />
                    <strong>
                      {cardAction.phase === 'working'
                        ? 'Processando…'
                        : 'Quase lá…'}
                    </strong>
                    <p>{cardAction.message}</p>
                  </div>
                ) : null}

                <div className="recon-card-main">
                  <div className="recon-card-meta">
                    <div className="recon-badges">
                      <span className={`badge ${kindClass(item.pluggy.kind)}`}>
                        {kindLabel(item.pluggy.kind)}
                      </span>
                      {isForeignCurrency(item.pluggy.currencyCode) ? (
                        <span className="badge kind-transfer">
                          {(item.pluggy.currencyCode ?? '').toUpperCase()}
                        </span>
                      ) : null}
                      {installmentLabel(item.pluggy) ? (
                        <span className="badge kind-installment">
                          {installmentLabel(item.pluggy)}
                        </span>
                      ) : null}
                    </div>
                    <strong>{item.pluggy.description}</strong>
                    <span>
                      {formatSmartDate(item.pluggy.date)} ·{' '}
                      {formatPluggyAccountLabel(item.pluggy)}
                      {item.pluggy.category ? ` · ${item.pluggy.category}` : ''}
                      {item.pluggy.purchaseDate
                        ? ` · compra ${formatSmartDate(item.pluggy.purchaseDate)}`
                        : ''}
                    </span>
                  </div>
                  <PluggyAmountDisplay
                    pluggy={item.pluggy}
                    editableCents={linkAmountForItem(item)}
                    disabled={anyBusy}
                    onEditableCentsChange={(cents) =>
                      setLinkAmountForItem(item.pluggy.id, cents)
                    }
                  />
                </div>

                {invoicePayment ? (
                  <div className="suggestions invoice-payment-hint">
                    <div className="suggestions-head">
                      <strong>Pagamento de fatura (conta bancária)</strong>
                      <span>
                        Saída no banco para quitar fatura de cartão — não é
                        compra nem lançamento comum. Escolha o cartão e a fatura
                        no Organizze para registrar o pagamento e conciliar com
                        o Open Finance.
                      </span>
                    </div>
                  </div>
                ) : null}

                {isSamePersonTransfer(item.pluggy) ? (
                  <div className="suggestions transfer-hint">
                    <div className="suggestions-head">
                      <strong>Transferência entre contas</strong>
                      <span>
                        {item.pluggy.transferCounterpart
                          ? `Encontramos o outro lado Open Finance (${formatTransferAccountHint(item.pluggy.transferCounterpart)}). Registrar como transferência mescla os 2 registros.`
                          : 'Mesmo sem o Pix de recebimento na outra conta, você pode registrar a transferência no Organizze e escolher a conta destino. Se o outro lado já foi criado no Organizze, use Vincular abaixo.'}
                      </span>
                    </div>
                  </div>
                ) : null}

                {!invoicePayment &&
                !isSamePersonTransfer(item.pluggy) &&
                item.historySuggestion ? (
                  <div className="suggestions history-hint">
                    <div className="suggestions-head is-row">
                      <strong>Com base em conciliações anteriores</strong>
                      <span className="match-hint suggestions-info">
                        {item.historySuggestion.occurrences}×
                      </span>
                    </div>
                    <p className="history-hint-summary">
                      {[
                        item.historySuggestion.categoryName,
                        item.historySuggestion.tags.length > 0
                          ? item.historySuggestion.tags.join(', ')
                          : null,
                        item.historySuggestion.suggestedOrganizzeDescription,
                      ]
                        .filter((part): part is string => Boolean(part))
                        .join(' · ') || item.historySuggestion.samplePluggyDescription}
                    </p>
                    <div className="history-hint-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={anyBusy}
                        onClick={() => openCreateModal(item, true)}
                      >
                        Criar assim
                      </button>
                    </div>
                  </div>
                ) : null}

                {!invoicePayment && item.suggestions.length > 0 ? (
                  <div className="suggestions">
                    <div className="suggestions-head is-row">
                      <strong>Sugestões no Organizze</strong>
                      <span className="match-hint suggestions-info">
                        <button
                          type="button"
                          className="suggestions-info-btn"
                          aria-label="Como funciona vincular"
                          tabIndex={0}
                        >
                          ?
                        </button>
                        <span className="match-hint-tooltip" role="tooltip">
                          <strong>Ao vincular</strong>
                          <span>
                            Marca o lançamento como pago no Organizze e grava o
                            ID Pluggy nas observações.
                          </span>
                          <span className="match-hint-note">
                            Edite o valor no topo do card se quiser gravar um
                            valor diferente da sugestão.
                          </span>
                        </span>
                      </span>
                    </div>
                    <ul>
                      {item.suggestions.map((candidate) => {
                        const linkingThis =
                          cardAction?.kind === 'link' &&
                          cardAction.candidateId ===
                            candidate.organizzeTransactionId
                        const destination = candidateDestination(candidate)
                        const metaParts = [
                          formatSmartDate(candidate.date),
                          destination,
                          candidate.categoryName,
                          candidate.totalInstallments &&
                          candidate.totalInstallments > 1 &&
                          candidate.installment
                            ? `parcela ${candidate.installment}/${candidate.totalInstallments}`
                            : null,
                          candidate.paid ? null : 'em aberto',
                          candidate.recurring ? 'fixo' : null,
                          candidate.fromHistory ? 'padrão anterior' : null,
                        ].filter((part): part is string => Boolean(part))
                        const amountClass =
                          candidate.amountCents < 0
                            ? 'neg'
                            : candidate.amountCents > 0
                              ? 'pos'
                              : ''
                        const ofAmountCents = item.pluggy.organizzeAmountCents
                        const hasAmountDiff = candidate.amountDiffCents > 0
                        const hasDateDiff = candidate.daysDiff > 0
                        return (
                          <li key={candidate.organizzeTransactionId}>
                            <div className="suggestion-body">
                              <span>{candidate.description}</span>
                              <small>{metaParts.join(' · ')}</small>
                            </div>
                            <div className="suggestion-side is-inline">
                              <div className="suggestion-amount-block">
                                <div
                                  className={`suggestion-amount ${amountClass}`}
                                >
                                  {formatBRL(candidate.amountCents)}
                                </div>
                                {hasAmountDiff || hasDateDiff ? (
                                  <span className="match-hint">
                                    <span
                                      className="match-hint-badge"
                                      tabIndex={0}
                                    >
                                      {hasAmountDiff
                                        ? `≠ ${formatBRL(candidate.amountDiffCents)}`
                                        : null}
                                      {hasAmountDiff && hasDateDiff
                                        ? ' · '
                                        : null}
                                      {hasDateDiff
                                        ? `${candidate.daysDiff}d`
                                        : null}
                                    </span>
                                    <span
                                      className="match-hint-tooltip"
                                      role="tooltip"
                                    >
                                      <strong>
                                        Comparado ao Open Finance
                                      </strong>
                                      {hasAmountDiff ? (
                                        <>
                                          <span>
                                            Open Finance:{' '}
                                            <em>
                                              {formatBRL(ofAmountCents)}
                                            </em>
                                          </span>
                                          <span>
                                            Nesta sugestão:{' '}
                                            <em>
                                              {formatBRL(
                                                candidate.amountCents,
                                              )}
                                            </em>
                                          </span>
                                          <span>
                                            Diferença:{' '}
                                            <em>
                                              {formatBRL(
                                                candidate.amountDiffCents,
                                              )}
                                            </em>
                                          </span>
                                        </>
                                      ) : null}
                                      {hasDateDiff ? (
                                        <span>
                                          Datas:{' '}
                                          <em>
                                            {candidate.daysDiff}{' '}
                                            {candidate.daysDiff === 1
                                              ? 'dia'
                                              : 'dias'}{' '}
                                            de diferença
                                          </em>
                                        </span>
                                      ) : null}
                                      <span className="match-hint-note">
                                        Ao vincular, usa o valor editável no
                                        topo do card.
                                      </span>
                                    </span>
                                  </span>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                className="btn"
                                disabled={anyBusy}
                                onClick={() => {
                                  const amountCents = linkAmountForItem(item)
                                  if (amountCents === 0) {
                                    onError(
                                      'Informe um valor válido para o Organizze',
                                    )
                                    return
                                  }
                                  void link(item, candidate, { amountCents })
                                }}
                              >
                                {linkingThis ? (
                                  <>
                                    <span className="spinner sm" aria-hidden />
                                    Vinculando…
                                  </>
                                ) : (
                                  'Vincular'
                                )}
                              </button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : !isSamePersonTransfer(item.pluggy) && !invoicePayment ? (
                  <p className="no-suggestions">
                    Sem sugestões próximas (valor/data fora da tolerância) —
                    use <strong>Buscar lançamento</strong>, Criar ou Ignorar.
                  </p>
                ) : null}

                <div
                  className={`recon-actions${invoicePayment ? ' is-invoice-payment' : ''}`}
                >
                  {invoicePayment ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={anyBusy}
                      onClick={() => openInvoicePaymentModal(item)}
                    >
                      Registrar pagamento de fatura
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn ghost"
                        disabled={anyBusy}
                        onClick={() => openSearchModal(item)}
                      >
                        Buscar lançamento
                      </button>
                      <button
                        type="button"
                        className="btn ghost"
                        disabled={anyBusy}
                        onClick={() => openCreateModal(item, false)}
                      >
                        {isSamePersonTransfer(item.pluggy)
                          ? 'Transferir entre contas'
                          : isInstallmentSeriesCreate(item.pluggy)
                            ? `Criar parcelada (${remainingInstallments(item.pluggy.installmentNumber, item.pluggy.totalInstallments)}x)`
                            : 'Criar lançamento'}
                      </button>
                      {item.pluggy.kind === 'credit_purchase' ? (
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={anyBusy}
                          onClick={() => {
                            onError(null)
                            setCardLendItem(item)
                            void loadInvoices(item.pluggy.mappedOrganizzeTargetId)
                          }}
                        >
                          Emprestei o cartão
                        </button>
                      ) : null}
                    </>
                  )}
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={anyBusy}
                    onClick={() => setIgnoreConfirmItem(item)}
                  >
                    {cardAction?.kind === 'ignore' ? 'Ignorando…' : 'Ignorar'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
          )}
        </>
      )}
      </PullToRefresh>

      {ignoreConfirmItem ? (
        <ConfirmDialog
          title="Ignorar transação"
          message="Ignorar esta transação? Ela sai da fila deste app."
          confirmLabel="Ignorar"
          busyLabel="Ignorando…"
          busy={
            action?.kind === 'ignore' &&
            action.pluggyId === ignoreConfirmItem.pluggy.id
          }
          danger
          onCancel={() => {
            if (action?.kind === 'ignore') {
              return
            }
            setIgnoreConfirmItem(null)
          }}
          onConfirm={() => void ignore(ignoreConfirmItem)}
        />
      ) : null}

      {cardLendItem ? (
        <CardLendModal
          pluggy={cardLendItem.pluggy}
          cardName={
            creditCards.find(
              (card) =>
                card.id === cardLendItem.pluggy.mappedOrganizzeTargetId,
            )?.name ?? formatPluggyAccountLabel(cardLendItem.pluggy)
          }
          invoices={
            invoicesByCard[cardLendItem.pluggy.mappedOrganizzeTargetId] ?? []
          }
          accounts={organizzeAccounts}
          creditCards={creditCards}
          categories={categories}
          busy={modalBusy && action?.kind === 'card-lend'}
          onClose={() => {
            if (action?.kind === 'card-lend') {
              return
            }
            setCardLendItem(null)
          }}
          onOpenInvoices={() => {
            void loadInvoices(cardLendItem.pluggy.mappedOrganizzeTargetId)
          }}
          onError={onError}
          onSubmit={(payload) => void submitCardLend(cardLendItem, payload)}
        />
      ) : null}

      {createItem ? (
        <BottomSheet
          onClose={closeCreateModal}
          busy={modalBusy}
          busyLabel={
            action?.kind === 'invoice'
              ? 'Registrando pagamento…'
              : action?.kind === 'transfer'
                ? 'Registrando transferência…'
                : 'Criando lançamento…'
          }
          busyHint={action?.message}
          labelledBy="create-tx-title"
          title={
            createIsTransfer
              ? 'Transferência entre contas'
              : createIsInvoicePayment
                ? 'Pagamento de fatura'
                : createIsInstallmentSeries
                  ? `Criar compra parcelada (${createSeriesRemaining}x)`
                  : 'Criar lançamento'
          }
          subtitle={
            createIsTransfer
              ? 'Cria uma transferência no Organizze (saída + entrada) e grava o ID Pluggy nas observações.'
              : createIsInvoicePayment
                ? 'Marca a fatura do cartão como paga no Organizze e concilia com esta saída bancária do Open Finance.'
                : createIsInstallmentSeries
                  ? 'O Organizze cria as próximas parcelas nas faturas seguintes. Valor = parcela atual.'
                  : 'Confira destino, valor e data antes de enviar ao Organizze.'
          }
        >
            <div className="settings-form modal-body">
              <div className="create-destination" aria-label="Resumo do lançamento">
                <div className="create-destination-row">
                  <span>Valor</span>
                  <strong
                    className={
                      createItem.pluggy.organizzeAmountCents < 0 ? 'neg' : 'pos'
                    }
                  >
                    {isForeignCurrency(createItem.pluggy.currencyCode)
                      ? formatMoney(
                          createItem.pluggy.amountCents,
                          createItem.pluggy.currencyCode ?? 'USD',
                        )
                      : formatBRL(createItem.pluggy.organizzeAmountCents)}
                  </strong>
                </div>
                {isForeignCurrency(createItem.pluggy.currencyCode) &&
                createItem.pluggy.amountInAccountCurrencyCents != null ? (
                  <div className="create-destination-row">
                    <span>Em reais (fatura)</span>
                    <strong
                      className={
                        createItem.pluggy.organizzeAmountCents < 0
                          ? 'neg'
                          : 'pos'
                      }
                    >
                      {formatBRL(createItem.pluggy.organizzeAmountCents)}
                    </strong>
                  </div>
                ) : null}
                <div className="create-destination-row">
                  <span>Data</span>
                  <strong>{formatDateBR(createItem.pluggy.date)}</strong>
                </div>
                {createIsTransfer ? (
                  <>
                    <div className="create-destination-row">
                      <span>
                        {createItem.pluggy.organizzeAmountCents < 0
                          ? 'Conta de origem'
                          : 'Conta de destino'}
                      </span>
                      <strong>{createOrganizzeDestination ?? '—'}</strong>
                    </div>
                    <div className="create-destination-row">
                      <span>Origem Pluggy</span>
                      <strong>
                        {formatPluggyAccountLabel(createItem.pluggy)}
                      </strong>
                    </div>
                    {createItem.pluggy.transferCounterpart ? (
                      <div className="create-destination-row">
                        <span>Outro lado Open Finance</span>
                        <strong>
                          {formatTransferAccountHint(
                            createItem.pluggy.transferCounterpart,
                          )}
                        </strong>
                      </div>
                    ) : (
                      <div className="create-destination-row">
                        <span>Outro lado Open Finance</span>
                        <strong>Ainda não apareceu na fila</strong>
                      </div>
                    )}
                  </>
                ) : createIsInvoicePayment ? (
                  <>
                    <div className="create-destination-row">
                      <span>Conta bancária (Open Finance)</span>
                      <strong>
                        {formatPluggyAccountLabel(createItem.pluggy)}
                      </strong>
                    </div>
                    <div className="create-destination-row">
                      <span>Desconta no Organizze</span>
                      <strong>
                        {invoicePaymentAccountOptions.find(
                          (option) => option.value === invoicePaymentAccountId,
                        )?.label ?? 'Selecione a conta…'}
                      </strong>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="create-destination-row">
                      <span>Destino no Organizze</span>
                      <strong>{createOrganizzeDestination ?? '—'}</strong>
                    </div>
                    <div className="create-destination-row">
                      <span>Origem Pluggy</span>
                      <strong>
                        {formatPluggyAccountLabel(createItem.pluggy)}
                      </strong>
                    </div>
                    {createItem.pluggy.kind === 'credit_purchase' ? (
                      <div className="create-destination-row">
                        <span>Fatura</span>
                        <strong>
                          {createSelectedInvoice
                            ? invoiceOptionLabel(createSelectedInvoice).title
                            : 'Selecionando…'}
                        </strong>
                      </div>
                    ) : null}
                    {createIsInstallmentSeries && createInstallments ? (
                      <div className="create-destination-row">
                        <span>Parcelas no Organizze</span>
                        <strong>
                          {createSeriesRemaining}x a partir desta (Parcela{' '}
                          {createInstallments.installmentNumber}/
                          {createInstallments.totalInstallments})
                        </strong>
                      </div>
                    ) : null}
                  </>
                )}
              </div>

              {createIsInvoicePayment ? (
                <>
                  <label>
                    Cartão
                    <CreditCardPicker
                      cards={creditCards}
                      value={invoiceCardId}
                      disabled={modalBusy}
                      onChange={(next) => {
                        setInvoiceCardId(next)
                        setInvoiceId('')
                        if (next) {
                          void loadInvoices(Number(next))
                        }
                        setInvoicePaymentAccountId(
                          suggestInvoicePaymentAccountId(
                            next,
                            createItem.pluggy,
                            creditCards,
                            organizzeAccounts,
                          ),
                        )
                      }}
                    />
                  </label>
                  {invoiceCardId ? (
                    <label>
                      Fatura
                      <InvoicePicker
                        invoices={invoicesByCard[Number(invoiceCardId)] ?? []}
                        value={invoiceId}
                        disabled={modalBusy}
                        emptyLabel="Escolher fatura…"
                        onOpen={() => void loadInvoices(Number(invoiceCardId))}
                        onChange={setInvoiceId}
                      />
                    </label>
                  ) : null}
                  <label>
                    Conta que desconta o saldo
                    <OptionPicker
                      value={invoicePaymentAccountId}
                      options={invoicePaymentAccountOptions}
                      disabled={modalBusy}
                      placeholder="Escolher conta…"
                      searchable
                      onChange={setInvoicePaymentAccountId}
                    />
                  </label>
                </>
              ) : (
                <>
              <label>
                Descrição
                <input
                  value={importDescription}
                  disabled={modalBusy}
                  onChange={(event) => setImportDescription(event.target.value)}
                />
              </label>

              <label>
                {createIsTransfer
                  ? 'Valor da transferência (R$)'
                  : 'Valor no Organizze (R$)'}
                <MoneyInput
                  valueCents={importAmountCents}
                  disabled={modalBusy}
                  allowNegative={!createIsTransfer}
                  onChangeCents={setImportAmountCents}
                />
              </label>

              {createIsCardPurchase ? (
                <div className="create-installments">
                  <label className="create-installments-toggle">
                    <input
                      type="checkbox"
                      checked={importInstallments.enabled}
                      disabled={modalBusy}
                      onChange={(event) =>
                        setImportInstallments((current) => ({
                          ...current,
                          enabled: event.target.checked,
                        }))
                      }
                    />
                    <span>Compra parcelada</span>
                  </label>
                  {importInstallments.enabled ? (
                    <>
                      <div className="create-installments-fields">
                        <label>
                          Parcela atual
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={MAX_MANUAL_INSTALLMENTS}
                            value={importInstallments.current}
                            disabled={modalBusy}
                            onChange={(event) =>
                              setImportInstallments((current) => ({
                                ...current,
                                current: event.target.value,
                              }))
                            }
                          />
                        </label>
                        <label>
                          Total de parcelas
                          <input
                            type="number"
                            inputMode="numeric"
                            min={2}
                            max={MAX_MANUAL_INSTALLMENTS}
                            value={importInstallments.total}
                            disabled={modalBusy}
                            onChange={(event) =>
                              setImportInstallments((current) => ({
                                ...current,
                                total: event.target.value,
                              }))
                            }
                          />
                        </label>
                      </div>
                      <small className="field-hint">
                        {createInstallments && importAmountCents
                          ? `Valor acima = parcela. Cria ${createSeriesRemaining}x de ${formatBRL(Math.abs(importAmountCents))} · total ${formatBRL(Math.abs(importAmountCents) * createInstallments.totalInstallments)}`
                          : `Total entre 2 e ${MAX_MANUAL_INSTALLMENTS}, parcela atual até o total.`}
                      </small>
                    </>
                  ) : null}
                </div>
              ) : null}

              {createIsTransfer ? (
                <label>
                  {createItem.pluggy.organizzeAmountCents < 0
                    ? 'Conta de destino'
                    : 'Conta de origem'}
                  <select
                    value={transferOtherAccountId}
                    disabled={modalBusy}
                    onChange={(event) =>
                      setTransferOtherAccountId(event.target.value)
                    }
                  >
                    <option value="">Selecione a outra conta…</option>
                    {transferAccountOptions.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <>
                  <label>
                    Categoria
                    <CategoryPicker
                      categories={categories}
                      value={importCategoryId}
                      amountCents={
                        importAmountCents ??
                        createItem.pluggy.organizzeAmountCents
                      }
                      disabled={modalBusy}
                      onChange={setImportCategoryId}
                    />
                  </label>

                  <label>
                    Tags
                    <TagPicker
                      suggestions={organizzeTags}
                      value={importTags}
                      disabled={modalBusy}
                      onChange={setImportTags}
                    />
                    <small className="field-hint">
                      Selecione existentes ou digite e Enter para criar.
                    </small>
                  </label>

                  {createItem.pluggy.kind === 'credit_purchase' ? (
                    <label>
                      Fatura do cartão
                      <InvoicePicker
                        invoices={
                          invoicesByCard[
                            createItem.pluggy.mappedOrganizzeTargetId
                          ] ?? []
                        }
                        value={invoiceId}
                        disabled={modalBusy}
                        emptyLabel="Carregando fatura…"
                        onOpen={() =>
                          void loadInvoices(
                            createItem.pluggy.mappedOrganizzeTargetId,
                          )
                        }
                        onChange={setInvoiceId}
                      />
                    </label>
                  ) : null}
                </>
              )}
                </>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={modalBusy}
                  onClick={closeCreateModal}
                >
                  Cancelar
                </button>
                {createIsTransfer ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={modalBusy || !transferOtherAccountId}
                    onClick={() => void transferTx(createItem)}
                  >
                    Registrar transferência
                  </button>
                ) : createIsInvoicePayment ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={
                      modalBusy ||
                      !invoiceCardId ||
                      !invoiceId ||
                      !invoicePaymentAccountId
                    }
                    onClick={() => void payInvoice(createItem)}
                  >
                    Registrar pagamento de fatura
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    disabled={modalBusy}
                    onClick={() => void importTx(createItem)}
                  >
                    {createIsInstallmentSeries
                      ? `Criar compra parcelada (${createSeriesRemaining}x)`
                      : 'Criar no Organizze'}
                  </button>
                )}
              </div>
            </div>
        </BottomSheet>
      ) : null}

      {searchItem ? (
        <BottomSheet
          onClose={closeSearchModal}
          busy={modalBusy || searchLoading}
          busyLabel={modalBusy ? 'Vinculando…' : 'Buscando…'}
          busyHint={
            modalBusy
              ? (action?.message ?? 'Atualizando Organizze.')
              : undefined
          }
          labelledBy="search-link-title"
          title="Buscar lançamento"
          subtitle="Busque por descrição, categoria ou tipo — o valor não precisa ser igual. Ao vincular, você define o valor no Organizze."
        >
          <div className="settings-form modal-body">
            <div className="create-destination">
              <div className="create-destination-row">
                <span>Open Finance</span>
                <strong>{searchItem.pluggy.description}</strong>
              </div>
              <div className="create-destination-row">
                <span>Conta OF</span>
                <strong>
                  {organizzeDestinationLabel(
                    searchItem.pluggy,
                    creditCards,
                    organizzeAccounts,
                  )}
                </strong>
              </div>
              <div className="create-destination-row">
                <span>Valor / data</span>
                <strong>
                  {formatBRL(searchItem.pluggy.organizzeAmountCents)} ·{' '}
                  {formatSmartDate(searchItem.pluggy.date)}
                </strong>
              </div>
            </div>

            <label>
              Buscar
              <input
                value={searchQuery}
                disabled={modalBusy || searchLoading}
                placeholder="Descrição, categoria, conta…"
                autoFocus
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </label>

            <div className="search-link-filters">
              <label>
                Tipo
                <OptionPicker
                  value={searchKind}
                  disabled={modalBusy || searchLoading}
                  options={[
                    { value: 'all', label: 'Todos' },
                    { value: 'account', label: 'Conta' },
                    { value: 'credit_card', label: 'Cartão' },
                  ]}
                  onChange={(value) =>
                    setSearchKind(value as 'all' | 'account' | 'credit_card')
                  }
                />
              </label>
              <label>
                Categoria
                <CategoryPicker
                  categories={categories}
                  value={searchCategoryId}
                  amountCents={searchItem.pluggy.organizzeAmountCents}
                  kindMode="all"
                  emptyLabel="Todas"
                  triggerMode="simple"
                  disabled={modalBusy || searchLoading}
                  onChange={setSearchCategoryId}
                />
              </label>
              <label>
                Situação
                <OptionPicker
                  value={searchPaid}
                  disabled={modalBusy || searchLoading}
                  options={[
                    { value: 'all', label: 'Todas' },
                    { value: 'open', label: 'Em aberto' },
                    { value: 'paid', label: 'Pagas' },
                  ]}
                  onChange={(value) =>
                    setSearchPaid(value as 'all' | 'open' | 'paid')
                  }
                />
              </label>
              <label className="search-link-account">
                Conta
                <OptionPicker
                  value={searchAccountKey}
                  disabled={modalBusy || searchLoading}
                  searchable
                  placeholder="Todas"
                  options={searchDestinationOptions}
                  onChange={setSearchAccountKey}
                />
              </label>
            </div>

            {searchItem.pluggy.mappedTargetType === 'account' ? (
              <label className="search-link-settle-account">
                Conta no Organizze ao vincular
                <OptionPicker
                  value={searchLinkAccountId}
                  disabled={modalBusy || searchLoading}
                  searchable
                  placeholder="Selecione a conta"
                  options={searchLinkAccountOptions}
                  onChange={setSearchLinkAccountId}
                />
                <small className="field-hint">
                  Se o lançamento estiver em outra conta, escolha aqui onde o
                  pagamento/recebimento deve ficar.
                </small>
              </label>
            ) : null}

            <label>
              Valor no Organizze ao vincular (R$)
              <MoneyInput
                valueCents={searchLinkAmountCents}
                disabled={modalBusy || searchLoading}
                allowNegative
                onChangeCents={setSearchLinkAmountCents}
              />
            </label>

            {searchLoading ? (
              <div className="empty loading-empty">
                <span className="spinner lg" aria-hidden />
                <strong>Carregando lançamentos…</strong>
              </div>
            ) : searchCandidates.length === 0 ? (
              <div className="empty">
                <strong>Nenhum lançamento encontrado</strong>
                <p>
                  Ajuste o texto ou os filtros de tipo, categoria, situação e
                  conta. O valor não precisa ser o mesmo.
                </p>
              </div>
            ) : (
              <div className="suggestions search-link-results">
                <div className="suggestions-head">
                  <strong>
                    {searchCandidates.length} resultado
                    {searchCandidates.length === 1 ? '' : 's'}
                  </strong>
                  <span>
                    ±90 dias em torno de{' '}
                    {formatSmartDate(searchItem.pluggy.date)}
                  </span>
                </div>
                <ul>
                  {searchCandidates.map((candidate) => {
                    const linkingThis =
                      action?.kind === 'link' &&
                      action.candidateId === candidate.organizzeTransactionId
                    const destination = candidateDestination(candidate)
                    const ofAmountCents = searchItem.pluggy.organizzeAmountCents
                    const linkAccountIdNum = searchLinkAccountId
                      ? Number(searchLinkAccountId)
                      : null
                    const accountMismatch =
                      searchItem.pluggy.mappedTargetType === 'account' &&
                      linkAccountIdNum !== null &&
                      Number.isFinite(linkAccountIdNum) &&
                      candidate.accountId != null &&
                      candidate.accountId !== linkAccountIdNum
                    const metaParts = [
                      formatSmartDate(candidate.date),
                      destination,
                      candidate.categoryName,
                      candidate.creditCardId
                        ? 'cartão'
                        : candidate.accountId
                          ? 'conta'
                          : null,
                      candidate.paid ? null : 'em aberto',
                      accountMismatch ? 'outra conta' : null,
                    ].filter((part): part is string => Boolean(part))
                    const hasAmountDiff = candidate.amountDiffCents > 0
                    const hasDateDiff = candidate.daysDiff > 0
                    const amountClass =
                      candidate.amountCents < 0
                        ? 'neg'
                        : candidate.amountCents > 0
                          ? 'pos'
                          : ''
                    return (
                      <li key={candidate.organizzeTransactionId}>
                        <div className="suggestion-body">
                          <span>{candidate.description}</span>
                          <small className="search-candidate-meta">
                            <span>{metaParts.join(' · ')}</span>
                            {accountMismatch ? (
                              <span className="search-account-mismatch">
                                Ao vincular, move para a conta escolhida acima
                              </span>
                            ) : null}
                          </small>
                        </div>
                        <div className="suggestion-side is-inline">
                          <div className="suggestion-amount-block">
                            <div
                              className={`suggestion-amount ${amountClass}`}
                            >
                              {formatBRL(candidate.amountCents)}
                            </div>
                            {hasAmountDiff || hasDateDiff ? (
                              <span className="match-hint">
                                <span className="match-hint-badge" tabIndex={0}>
                                  {hasAmountDiff
                                    ? `≠ ${formatBRL(candidate.amountDiffCents)}`
                                    : null}
                                  {hasAmountDiff && hasDateDiff ? ' · ' : null}
                                  {hasDateDiff
                                    ? `${candidate.daysDiff}d`
                                    : null}
                                </span>
                                <span
                                  className="match-hint-tooltip"
                                  role="tooltip"
                                >
                                  <strong>Comparado ao Open Finance</strong>
                                  {hasAmountDiff ? (
                                    <>
                                      <span>
                                        Open Finance:{' '}
                                        <em>{formatBRL(ofAmountCents)}</em>
                                      </span>
                                      <span>
                                        Neste lançamento:{' '}
                                        <em>
                                          {formatBRL(candidate.amountCents)}
                                        </em>
                                      </span>
                                      <span>
                                        Diferença:{' '}
                                        <em>
                                          {formatBRL(candidate.amountDiffCents)}
                                        </em>
                                      </span>
                                    </>
                                  ) : null}
                                  {hasDateDiff ? (
                                    <span>
                                      Datas:{' '}
                                      <em>
                                        {candidate.daysDiff}{' '}
                                        {candidate.daysDiff === 1
                                          ? 'dia'
                                          : 'dias'}{' '}
                                        de diferença
                                      </em>
                                    </span>
                                  ) : null}
                                  <span className="match-hint-note">
                                    Ao vincular, o valor usado é o do campo
                                    acima.
                                  </span>
                                </span>
                              </span>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            className="btn"
                            disabled={modalBusy}
                            onClick={() => {
                              const amountCents = searchLinkAmountCents
                              if (amountCents === null || amountCents === 0) {
                                onError(
                                  'Informe um valor válido para o Organizze',
                                )
                                return
                              }
                              const accountId =
                                searchItem.pluggy.mappedTargetType ===
                                  'account' && searchLinkAccountId
                                  ? Number(searchLinkAccountId)
                                  : undefined
                              if (
                                searchItem.pluggy.mappedTargetType ===
                                  'account' &&
                                (accountId === undefined ||
                                  !Number.isFinite(accountId))
                              ) {
                                onError(
                                  'Selecione a conta do Organizze para o pagamento',
                                )
                                return
                              }
                              void link(searchItem, candidate, {
                                amountCents,
                                ...(accountId !== undefined
                                  ? { accountId }
                                  : {}),
                              })
                            }}
                          >
                            {linkingThis ? (
                              <>
                                <span className="spinner sm" aria-hidden />
                                Vinculando…
                              </>
                            ) : (
                              'Vincular'
                            )}
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn ghost"
                disabled={modalBusy}
                onClick={closeSearchModal}
              >
                Fechar
              </button>
            </div>
          </div>
        </BottomSheet>
      ) : null}

      {ignoredOpen ? (
        <BottomSheet
          onClose={() => {
            if (!restoringId) {
              setIgnoredOpen(false)
            }
          }}
          busy={Boolean(restoringId)}
          labelledBy="ignored-title"
          className="ignored-modal"
          title="Ignorados"
          subtitle={`Lançamentos ignorados em ${formatMonthTitle(yearMonth)}. Restaurar coloca de volta na fila.`}
        >
            <div className="modal-body ignored-body">
              {ignoredLoading ? (
                <div className="empty loading-empty">
                  <span className="spinner lg" aria-hidden />
                  <strong>Carregando ignorados…</strong>
                </div>
              ) : ignoredInMonth.length === 0 ? (
                <div className="empty">
                  <strong>Nenhum ignorado</strong>
                  <p>Quando você ignorar um item, ele aparece aqui.</p>
                </div>
              ) : (
                <ul className="ignored-list">
                  {ignoredInMonth.map((item) => {
                    const snap = item.snapshot
                    const busy = restoringId === item.pluggyTransactionId
                    return (
                      <li key={item.id} className="ignored-row">
                        <div className="ignored-meta">
                          <div className="recon-badges">
                            <span className="badge kind-bank">Ignorado</span>
                            {snap ? (
                              <span
                                className={`badge ${kindClass(snap.kind)}`}
                              >
                                {kindLabel(snap.kind)}
                              </span>
                            ) : null}
                            {snap &&
                            snap.totalInstallments &&
                            snap.totalInstallments > 1 &&
                            snap.installmentNumber ? (
                              <span className="badge kind-installment">
                                Parcela {snap.installmentNumber}/
                                {snap.totalInstallments}
                              </span>
                            ) : null}
                          </div>
                          <strong>
                            {snap?.description ?? item.pluggyTransactionId}
                          </strong>
                          <span>
                            {snap
                              ? `${formatDateBR(snap.date)} · ${snap.accountName}`
                              : 'Sem detalhes salvos (ignorado antes do snapshot)'}
                          </span>
                        </div>
                        <div className="ignored-side">
                          {snap ? (
                            <strong
                              className={`recon-amount ${
                                snap.organizzeAmountCents < 0 ? 'neg' : 'pos'
                              }`}
                            >
                              {formatBRL(snap.organizzeAmountCents)}
                            </strong>
                          ) : null}
                          <button
                            type="button"
                            className="btn"
                            disabled={Boolean(restoringId)}
                            onClick={() =>
                              void restoreIgnored(item.pluggyTransactionId)
                            }
                          >
                            {busy ? (
                              <>
                                <span className="spinner sm" aria-hidden />
                                Restaurando…
                              </>
                            ) : (
                              'Restaurar'
                            )}
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
        </BottomSheet>
      ) : null}

      {doneOpen ? (
        <BottomSheet
          onClose={() => {
            if (!restoringId && !undoConfirmItem) {
              setDoneOpen(false)
            }
          }}
          busy={Boolean(restoringId)}
          labelledBy="done-title"
          className="ignored-modal"
          title="Conciliados"
          subtitle={`Lançamentos já tratados em ${formatMonthTitle(yearMonth)}. Desfazer devolve o item à fila.`}
        >
          <div className="modal-body ignored-body">
            {doneLoading ? (
              <div className="empty loading-empty">
                <span className="spinner lg" aria-hidden />
                <strong>Carregando conciliados…</strong>
              </div>
            ) : doneItems.length === 0 ? (
              <div className="empty">
                <strong>Nenhum conciliado</strong>
                <p>
                  Vinculados, importados e pagamentos de fatura deste mês
                  aparecem aqui.
                </p>
              </div>
            ) : (
              <ul className="ignored-list">
                {doneItems.map((item) => {
                  const snap = item.snapshot
                  const busy = restoringId === item.pluggyTransactionId
                  // Open Finance = valor Pluggy (mesmo do modal Buscar).
                  // Organizze = valor efetivo do lançamento após o vínculo.
                  const ofAmountCents =
                    snap?.organizzeAmountCents ?? snap?.amountCents ?? null
                  const ozAmountCents =
                    snap?.organizzeLinkedAmountCents ?? null
                  const ozName = snap?.organizzeDescription?.trim() || null
                  const ozAccount =
                    snap?.organizzeAccountName?.trim() || null
                  const ofKind = snap?.kind ?? 'bank'
                  const ozTypeLabel = organizzeTargetTypeLabel(
                    snap?.organizzeTargetType,
                  )
                  return (
                    <li key={item.id} className="ignored-row done-row">
                      <div className="ignored-meta done-meta">
                        <div className="recon-badges">
                          <span className="badge">
                            {doneDecisionLabel(item.decision)}
                          </span>
                          <span className={`badge ${kindClass(ofKind)}`}>
                            {kindLabel(ofKind)}
                          </span>
                          {snap &&
                          snap.totalInstallments &&
                          snap.totalInstallments > 1 &&
                          snap.installmentNumber ? (
                            <span className="badge kind-installment">
                              Parcela {snap.installmentNumber}/
                              {snap.totalInstallments}
                            </span>
                          ) : null}
                          {snap?.organizzeRecurring ? (
                            <span className="badge kind-bank">Fixo</span>
                          ) : null}
                          {snap ? (
                            <span className="badge">
                              {formatDateBR(snap.date)}
                            </span>
                          ) : null}
                        </div>

                        {snap ? (
                          <div className="done-compare">
                            <div className="done-compare-col">
                              <span className="done-compare-label">
                                Open Finance
                              </span>
                              <span
                                className={`badge ${kindClass(ofKind)} done-type-badge`}
                              >
                                {kindLabel(ofKind)}
                              </span>
                              <strong>
                                {snap.description?.trim() || '—'}
                              </strong>
                              <span>{snap.accountName || '—'}</span>
                              <strong
                                className={`recon-amount ${
                                  ofAmountCents != null && ofAmountCents < 0
                                    ? 'neg'
                                    : ofAmountCents != null && ofAmountCents > 0
                                      ? 'pos'
                                      : ''
                                }`}
                              >
                                {ofAmountCents != null
                                  ? formatBRL(ofAmountCents)
                                  : '—'}
                              </strong>
                            </div>
                            <div className="done-compare-col">
                              <span className="done-compare-label">
                                Organizze
                              </span>
                              {ozTypeLabel ? (
                                <span
                                  className={`badge ${
                                    snap.organizzeTargetType === 'credit_card'
                                      ? 'kind-credit'
                                      : 'kind-bank'
                                  } done-type-badge`}
                                >
                                  {ozTypeLabel}
                                </span>
                              ) : (
                                <span className="done-type-badge-spacer" />
                              )}
                              <strong>{ozName ?? '—'}</strong>
                              <span>{ozAccount ?? '—'}</span>
                              <strong
                                className={`recon-amount ${
                                  ozAmountCents != null && ozAmountCents < 0
                                    ? 'neg'
                                    : ozAmountCents != null && ozAmountCents > 0
                                      ? 'pos'
                                      : ''
                                }`}
                              >
                                {ozAmountCents != null
                                  ? formatBRL(ozAmountCents)
                                  : '—'}
                              </strong>
                            </div>
                          </div>
                        ) : (
                          <span>
                            Sem detalhes salvos (antes do snapshot)
                          </span>
                        )}
                      </div>
                      <div className="ignored-side">
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={Boolean(restoringId)}
                          onClick={() => setUndoConfirmItem(item)}
                        >
                          {busy ? (
                            <>
                              <span className="spinner sm" aria-hidden />
                              Desfazendo…
                            </>
                          ) : (
                            'Desfazer'
                          )}
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </BottomSheet>
      ) : null}

      {undoConfirmItem ? (
        <ConfirmDialog
          title="Desfazer conciliação"
          message={
            undoConfirmItem.decision === 'LINKED' &&
            undoConfirmItem.snapshot?.organizzeRecurring
              ? `Desfazer “${undoConfirmItem.snapshot?.description ?? 'este lançamento'}”? Como é um lançamento fixo, ele volta a ficar em aberto no Organizze e o item retorna à fila.`
              : `Desfazer “${undoConfirmItem.snapshot?.description ?? 'este lançamento'}”? O lançamento correspondente no Organizze será excluído e o item volta para a fila.`
          }
          confirmLabel="Desfazer"
          busyLabel="Desfazendo…"
          busy={restoringId === undoConfirmItem.pluggyTransactionId}
          danger
          onCancel={() => {
            if (restoringId) {
              return
            }
            setUndoConfirmItem(null)
          }}
          onConfirm={() => void undoDone(undoConfirmItem)}
        />
      ) : null}
    </section>
  )
}
