import { parseDate } from './import.ts'
import { addDays } from './recurrence.ts'

export interface QuickEntryOptions {
  today: string
  wallets: readonly { id: string; name: string }[]
  categories: readonly { id: string; name: string; type: string }[]
}

export interface QuickEntry {
  type?: 'income' | 'expense'
  amount?: string
  walletId?: string
  categoryId?: string
  date?: string
  payee?: string
}

// Words are compared without accents (see `plain`), so "hétfő" and "hetfo" both match.
// English, Hungarian and Slovak are all accepted, whatever the app language is.
const WEEKDAYS = [
  ['sunday', 'vasarnap', 'nedela'],
  ['monday', 'hetfo', 'pondelok'],
  ['tuesday', 'kedd', 'utorok'],
  ['wednesday', 'szerda', 'streda'],
  ['thursday', 'csutortok', 'stvrtok'],
  ['friday', 'pentek', 'piatok'],
  ['saturday', 'szombat', 'sobota'],
]
const TODAY = new Set(['today', 'ma', 'dnes'])
const YESTERDAY = new Set(['yesterday', 'tegnap', 'vcera'])
const TOMORROW = new Set(['tomorrow', 'holnap', 'zajtra'])
const INCOME_WORDS = new Set([
  'income',
  'received',
  'got',
  'earned',
  'bevetel',
  'kaptam',
  'kerestem',
  'prijem',
  'dostal',
  'dostala',
  'zarobil',
  'zarobila',
])
const FILLER = new Set([
  'with',
  'from',
  'on',
  'at',
  'in',
  'for',
  'by',
  'paid',
  'a',
  'az',
  'egy',
  'fizettem',
  's',
  'so',
  'z',
  'zo',
  'od',
  'v',
  'vo',
  'na',
  'u',
  'pre',
  'za',
  'zaplatil',
  'zaplatila',
])
const CURRENCY =
  'eur|usd|gbp|chf|czk|huf|pln|sek|nok|dkk|cad|aud|jpy|kč|ft|zł|[€$£¥]'
const AMOUNT = new RegExp(
  `^([+-]?)[€$£¥]?(\\d+(?:[.,]\\d{1,2})?)(?:${CURRENCY})?$`,
  'i',
)
// "150 000": one to three digits, then groups of three, as Hungarian and Slovak write it.
const FIRST_DIGITS = /^[+-]?[€$£¥]?\d{1,3}$/
const NEXT_DIGITS = new RegExp(`^\\d{3}(?:[.,]\\d{1,2})?(?:${CURRENCY})?$`, 'i')
const CURRENCY_WORD = new RegExp(`^(?:${CURRENCY})\\.?$`, 'i')

// Lower case without accents: "Včera" becomes "vcera".
const plain = (word: string) =>
  word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// A date word relative to today: "today", "yesterday", "tomorrow", a weekday (the latest
// one up to today), or an ISO date. Takes a word already passed through `plain`.
function dateFor(word: string, today: string): string | undefined {
  if (TODAY.has(word)) return today
  if (YESTERDAY.has(word)) return addDays(today, -1)
  if (TOMORROW.has(word)) return addDays(today, 1)
  if (/^\d{4}-\d{2}-\d{2}$/.test(word))
    return parseDate(word, 'YYYY-MM-DD') ?? undefined
  // "fri", "friday", "pén", "pia"; at least three letters, so "sun" works but "s" is a
  // payee. Slovak two-letter forms ("po", "so") are left out: they are common words.
  const weekday =
    word.length >= 3
      ? WEEKDAYS.findIndex((names) => names.some((day) => day.startsWith(word)))
      : -1
  if (weekday === -1) return undefined
  const current = new Date(`${today}T00:00:00Z`).getUTCDay()
  return addDays(today, -((current - weekday + 7) % 7))
}

// Reads a typed line like "coffee 3.20 cash yesterday" or "+1500 salary" into form values.
// Words that match nothing become the payee. A local parser, nothing is sent anywhere.
export function parseQuickEntry(
  text: string,
  { today, wallets, categories }: QuickEntryOptions,
): QuickEntry {
  const entry: QuickEntry = {}
  const rest: string[] = []
  const lower = (s: string) => s.trim().toLowerCase()
  let afterAmount = false

  const words = text.trim().split(/\s+/).filter(Boolean)
  for (let i = 0; i < words.length; i++) {
    let word = words[i]
    if (!entry.amount && FIRST_DIGITS.test(word))
      while (/^\D*\d+$/.test(word) && NEXT_DIGITS.test(words[i + 1] ?? ''))
        word += words[++i]
    const key = lower(word)
    // "800 Ft": the wallet decides the currency, so the word only must not become the payee.
    if (afterAmount && CURRENCY_WORD.test(word)) {
      afterAmount = false
      continue
    }
    afterAmount = false
    const amount = AMOUNT.exec(word)
    if (!entry.amount && amount) {
      entry.amount = amount[2]
      afterAmount = true
      if (amount[1] === '+') entry.type = 'income'
      continue
    }
    if (INCOME_WORDS.has(plain(key))) {
      entry.type = 'income'
      continue
    }
    const date = entry.date ? undefined : dateFor(plain(key), today)
    if (date) {
      entry.date = date
      continue
    }
    const wallet = entry.walletId
      ? undefined
      : wallets.find(
          (w) => lower(w.name) === key || lower(w.name).split(/\s+/)[0] === key,
        )
    if (wallet) {
      entry.walletId = wallet.id
      continue
    }
    const category = entry.categoryId
      ? undefined
      : categories.find(
          (c) =>
            (!entry.type || c.type === entry.type) &&
            (lower(c.name) === key ||
              (key.length >= 4 && lower(c.name).startsWith(key))),
        )
    if (category) {
      entry.categoryId = category.id
      if (category.type === 'income' || category.type === 'expense')
        entry.type = category.type
      continue
    }
    rest.push(word)
  }

  const payee = rest.filter((word) => !FILLER.has(plain(word))).join(' ')
  if (payee) entry.payee = payee.charAt(0).toUpperCase() + payee.slice(1)
  return entry
}
