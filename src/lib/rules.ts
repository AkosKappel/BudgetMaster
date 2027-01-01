export interface Rule {
  type: 'income' | 'expense'
  match: string
  categoryId: string
}

// What the server takes in one call; the import sends more in several.
export const RULES_MAX = 200

interface ReviewedRow {
  payee: string
  amount: number
  categoryId: string
  // What the rules or the payee history suggested.
  suggested: string
}

// Rows whose category was chosen differently from the suggestion, as rules for their payee
// (the whole payee text, so a rule never matches more than intended). One per type and
// payee, the last choice wins; a cleared category is not a rule.
export function rulesToRemember(rows: readonly ReviewedRow[]): Rule[] {
  const rules = new Map<string, Rule>()
  for (const { payee, amount, categoryId, suggested } of rows) {
    const match = payee.trim().slice(0, 60).trim().toLowerCase()
    if (match.length < 2 || !categoryId || categoryId === suggested) continue
    const type = amount > 0 ? 'income' : 'expense'
    rules.set(`${type}:${match}`, { type, match, categoryId })
  }
  return [...rules.values()]
}

// The rule for a payee: the longest `match` contained in it (case-insensitive), so
// "lidl" covers every Lidl store and "lidl petrol" can still point elsewhere.
export function ruleFor(
  payee: string,
  type: string,
  rules: readonly Rule[],
): Rule | undefined {
  const text = payee.trim().toLowerCase()
  if (!text) return undefined
  return rules
    .filter((rule) => rule.type === type && text.includes(rule.match))
    .reduce<Rule | undefined>(
      (best, rule) =>
        !best || rule.match.length > best.match.length ? rule : best,
      undefined,
    )
}
