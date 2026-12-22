import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  formatMoney,
  formatSignedMoney,
  formatTypedAmount,
  parseAmount,
  toInputAmount,
} from './money.ts'

test('formatMoney converts minor units by the currency exponent', () => {
  assert.equal(formatMoney(123456, 'EUR', 'en-US'), '€1,234.56')
  assert.equal(formatMoney(1, 'EUR', 'en-US'), '€0.01')
  assert.equal(formatMoney(-48416, 'EUR', 'en-US'), '-€484.16')
  assert.equal(formatMoney(500, 'JPY', 'en-US'), '¥500')
  assert.equal(formatMoney(20285, 'USD', 'en-US'), '$202.85')
  assert.equal(formatMoney(1500, 'HUF', 'en-US'), 'HUF 1,500')
})

test('formatSignedMoney uses a real minus sign', () => {
  assert.equal(formatSignedMoney(1200, 'EUR'), '+€12.00')
  assert.equal(formatSignedMoney(-320, 'EUR'), '−€3.20')
  assert.equal(formatSignedMoney(0, 'EUR'), '€0.00')
})

test('parseAmount reads decimal commas, points and thousands groups', () => {
  assert.equal(parseAmount('12'), 1200)
  assert.equal(parseAmount('12,5'), 1250)
  assert.equal(parseAmount('12.50'), 1250)
  assert.equal(parseAmount('0,01'), 1)
  assert.equal(parseAmount(',5'), 50)
  assert.equal(parseAmount('12,'), 1200)
  assert.equal(parseAmount('1,234'), 123400)
  assert.equal(parseAmount('1.234,56'), 123456)
  assert.equal(parseAmount('1,234.56'), 123456)
  assert.equal(parseAmount('1 234,56'), 123456)
  assert.equal(parseAmount('1500', 0), 1500)
  assert.equal(parseAmount('1,500', 0), 1500)
  assert.equal(parseAmount('1234.00', 0), 1234)
  assert.equal(parseAmount('1.234,00', 0), 1234)
  assert.equal(parseAmount('99,5', 0), 100)
  assert.equal(parseAmount(''), null)
  assert.equal(parseAmount('-5'), null)
  assert.equal(parseAmount('12a'), null)
  assert.equal(parseAmount('.'), null)
})

test('parseAmount adds up sums typed into the field', () => {
  assert.equal(parseAmount('12+4.50'), 1650)
  assert.equal(parseAmount('12,5 + 3'), 1550)
  assert.equal(parseAmount('3*2.40'), 720)
  assert.equal(parseAmount('3×2,40 + 1'), 820)
  assert.equal(parseAmount('20−5.25'), 1475)
  assert.equal(parseAmount('100/3'), 3333)
  // Fuel: a price with three decimals times litres, in either order.
  assert.equal(parseAmount('1.459*30'), 4377)
  assert.equal(parseAmount('30*1,459'), 4377)
  assert.equal(parseAmount('1,234.56*2'), 246912)
  assert.equal(parseAmount('2.5*3', 0), 8)
  assert.equal(parseAmount('1,234.56+0.44'), 123500)
  assert.equal(parseAmount('10/0'), null)
  assert.equal(parseAmount('5-10'), null)
  assert.equal(parseAmount('12+'), null)
  assert.equal(parseAmount('+12'), null)
  assert.equal(parseAmount('12++3'), null)
})

test('formatMoney uses the euro sign in Hungarian too', () => {
  assert.equal(formatMoney(29028, 'EUR', 'hu-HU'), '290,28 €')
})

test('formatTypedAmount signs income and expenses, never transfers', () => {
  assert.equal(formatTypedAmount('income', 1200, 'EUR'), '+€12.00')
  assert.equal(formatTypedAmount('expense', 320, 'EUR'), '−€3.20')
  assert.equal(formatTypedAmount('transfer', 5000, 'EUR'), '€50.00')
})

test('toInputAmount keeps the currency decimals', () => {
  assert.equal(toInputAmount(1250, 'EUR'), '12.50')
  assert.equal(toInputAmount(-300, 'EUR'), '-3.00')
  assert.equal(toInputAmount(1500, 'HUF'), '1500')
})
