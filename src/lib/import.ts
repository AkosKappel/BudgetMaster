import { z } from 'zod'

// Turning a bank's CSV columns into transactions. Pure functions, shared by the import
// page and its tests.

// What the server takes in one import; the page says so before sending more.
export const IMPORT_MAX_ROWS = 1000

export const DATE_FORMATS = [
  'YYYY-MM-DD',
  'DD.MM.YYYY',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
] as const
export type DateFormat = (typeof DATE_FORMATS)[number]

const PATTERNS: Record<DateFormat, RegExp> = {
  'YYYY-MM-DD': /^(?<y>\d{4})-(?<m>\d{1,2})-(?<d>\d{1,2})/,
  'DD.MM.YYYY': /^(?<d>\d{1,2})\.\s?(?<m>\d{1,2})\.\s?(?<y>\d{4})/,
  'DD/MM/YYYY': /^(?<d>\d{1,2})\/(?<m>\d{1,2})\/(?<y>\d{4})/,
  'MM/DD/YYYY': /^(?<m>\d{1,2})\/(?<d>\d{1,2})\/(?<y>\d{4})/,
}

// An ISO date, or null when the value does not match the format or is not a real day.
export function parseDate(value: string, format: DateFormat): string | null {
  const match = PATTERNS[format].exec(value.trim())
  if (!match?.groups) return null
  const { y, m, d } = match.groups
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const date = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso)
    ? iso
    : null
}

// The format that reads the most samples (exports end with totals or notes that read as
// nothing); on a tie the earlier one wins, so day-first beats month-first.
export function guessDateFormat(samples: string[]): DateFormat {
  const reads = (format: DateFormat) =>
    samples.filter((value) => parseDate(value, format) !== null).length
  return DATE_FORMATS.reduce((best, format) =>
    reads(format) > reads(best) ? format : best,
  )
}

// "-12,50", "1 234.56", "(80.00)" or "12.50-": a signed amount in minor units, or null.
export function parseSignedAmount(
  value: string,
  parse: (text: string) => number | null,
): number | null {
  const text = value.replace(/[^\d.,()\-−+]/g, '')
  if (!text) return null
  const negative =
    /^[-−]/.test(text) || /[-−]$/.test(text) || /^\(.*\)$/.test(text)
  const minor = parse(text.replace(/[()\-−+]/g, ''))
  if (minor === null) return null
  return negative ? -minor : minor
}

// Which column holds what, by index. Saved per bank layout (see `headerKey`).
export const importMappingSchema = z.object({
  date: z.int().min(0),
  dateFormat: z.enum(DATE_FORMATS),
  // One signed column, or separate columns for money out and money in.
  amount: z.int().min(0),
  outColumn: z.int().min(0),
  inColumn: z.int().min(0),
  split: z.boolean(),
  // -1 when the file has no payee column.
  payee: z.int().min(-1),
})
export type ImportMapping = z.infer<typeof importMappingSchema>

// Identifies a bank's export layout by its header row, ignoring case and spacing.
export const headerKey = (header: string[]) =>
  header.map((h) => h.trim().toLowerCase()).join('\u001f')

// A saved mapping only fits a file whose columns it can all point to.
export const fitsHeader = (mapping: ImportMapping, header: string[]) =>
  [
    mapping.date,
    mapping.amount,
    mapping.outColumn,
    mapping.inColumn,
    mapping.payee,
  ].every((column) => column < header.length)
