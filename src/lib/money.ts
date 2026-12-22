import { formatLocale } from './locale.ts'

// Amounts are stored in minor units (ISO 4217 exponent): cents for EUR, whole yen for JPY.
export function formatMoney(
  minor: number,
  currency: string,
  locale: string = formatLocale(),
  options: Intl.NumberFormatOptions = {},
) {
  // Building a formatter costs far more than using one, and every row and chart tick calls this.
  const key = `${locale}|${currency}|${JSON.stringify(options)}`
  let format = formatters.get(key)
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      // Hungarian formats would spell out "EUR"; people write "€" there too.
      currencyDisplay: locale.startsWith('hu') ? 'narrowSymbol' : 'symbol',
      ...options,
    })
    formatters.set(key, format)
  }
  return format.format(minor / 10 ** currencyDigits(currency))
}

const formatters = new Map<string, Intl.NumberFormat>()

// A stored amount as the text a form field starts with: "12.50", "1500" for forint.
export const toInputAmount = (minor: number, currency: string) => {
  const digits = currencyDigits(currency)
  return (minor / 10 ** digits).toFixed(digits)
}

// Chart axes and labels: "€1.2K".
export const formatCompactMoney = (minor: number, currency: string) =>
  formatMoney(minor, currency, undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  })

// Fixed rather than read from Intl, whose answer for HUF differs between engines. Must match
// `convert_minor` in the database (drizzle/0022_huf_has_no_minor_unit.sql).
export const currencyDigits = (currency: string) =>
  currency === 'JPY' || currency === 'HUF' ? 0 : 2

// Reads what people type: "12,5", "12.50", "1 234,56", "1,234.56", and sums like "12+4,50"
// or "3*2.40" (a receipt added up in the field). Multiplication and division bind first, and
// their numbers are plain factors with up to six decimals ("1.459*30"). Returns minor units, or null when the input is not
// an amount, divides by zero or comes out below zero.
export function parseAmount(input: string, digits = 2): number | null {
  const expression = input
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
  if (!/[+\-*/]/.test(expression)) return parseNumber(expression, digits)
  // Numbers at even indexes, operators at odd ones.
  const tokens = expression.split(/([+\-*/])/)
  let total = 0
  let sign = 1
  for (let i = 0; i < tokens.length; i += 2) {
    const isProduct = tokens[i + 1] === '*' || tokens[i + 1] === '/'
    let term = parseNumber(tokens[i], isProduct ? 6 : digits)
    if (term === null) return null
    while (tokens[i + 1] === '*' || tokens[i + 1] === '/') {
      const factor = parseNumber(tokens[i + 2] ?? '', 6)
      if (factor === null || (tokens[i + 1] === '/' && factor === 0))
        return null
      term =
        tokens[i + 1] === '*' ? (term * factor) / 1e6 : (term * 1e6) / factor
      i += 2
    }
    total += sign * (isProduct ? (term * 10 ** digits) / 1e6 : term)
    sign = tokens[i + 1] === '-' ? -1 : 1
  }
  const minor = Math.round(total)
  return Number.isSafeInteger(minor) && minor >= 0 ? minor : null
}

function parseNumber(input: string, digits: number): number | null {
  const cleaned = input.replace(/[\s\u00a0']/g, '')
  if (!/^[\d.,]+$/.test(cleaned) || !/\d/.test(cleaned)) return null
  const lastSeparator = Math.max(
    cleaned.lastIndexOf('.'),
    cleaned.lastIndexOf(','),
  )
  const decimals = cleaned.length - lastSeparator - 1
  // Up to two decimals are a fraction even for a currency without minor units, so a bank
  // export's "1234.00" yen reads as 1234, not 123400.
  const hasFraction = lastSeparator !== -1 && decimals <= Math.max(digits, 2)
  const whole = (
    hasFraction ? cleaned.slice(0, lastSeparator) : cleaned
  ).replace(/[.,]/g, '')
  const fraction = hasFraction ? cleaned.slice(lastSeparator + 1) : ''
  const minor =
    Number(whole || '0') * 10 ** digits +
    Math.round(
      Number(fraction.padEnd(digits, '0') || '0') /
        10 ** Math.max(fraction.length - digits, 0),
    )
  return Number.isSafeInteger(minor) ? minor : null
}

// "+€12.00" or "−€3.20" with a real minus sign; zero has no sign.
export function formatSignedMoney(minor: number, currency: string) {
  const sign = minor > 0 ? '+' : minor < 0 ? '−' : ''
  return sign + formatMoney(Math.abs(minor), currency)
}

// Income with a plus, expenses with a minus, transfers without a sign.
export const formatTypedAmount = (
  type: 'income' | 'expense' | 'transfer',
  minor: number,
  currency: string,
) =>
  type === 'transfer'
    ? formatMoney(minor, currency)
    : formatSignedMoney(type === 'income' ? minor : -minor, currency)
