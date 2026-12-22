import { z } from 'zod'

import { m } from '../paraglide/messages.js'

// Dates people can enter. A year far outside this range is a typo or an attack: recurring
// payments step through every date from their start, and past year 9999 ISO strings no
// longer sort as dates.
const FIRST_DATE = '1970-01-01'
const LAST_DATE = '2100-12-31'

export const isInDateRange = (date: string) =>
  date >= FIRST_DATE && date <= LAST_DATE

export const ledgerDate = z.iso.date().refine(isInDateRange, {
  error: () => m.setup_date_out_of_range(),
})
