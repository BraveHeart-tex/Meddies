import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  formatQuantity,
  isDoseQuantity,
  isMedicineType,
  isQuantityFor,
  isWritableMedicineType,
  isWritableQuantity,
  medicineTypeLabel,
  medicineTypeOptions,
  strengthHelp,
  parseQuantity,
  quantityLabel,
  quantityProblem,
  stockLeft,
  quantityRule,
  stepQuantity,
  unitName,
  writableMedicineTypes,
} from '../src/lib/quantity-policy'

const nbsp = '\u00a0'

test('Types: the menu lists the selectable Types in order, with Strength help per Type', () => {
  assert.deepEqual(medicineTypeOptions, [
    { value: 'tablet', label: 'Tablet' },
    { value: 'capsule', label: 'Capsule' },
    { value: 'liquid', label: 'Liquid' },
    { value: 'inhaler', label: 'Inhaler' },
    { value: 'drops', label: 'Drops' },
    { value: 'suppository', label: 'Suppository' },
    { value: 'ovule', label: 'Ovule' },
    { value: 'spray', label: 'Spray' },
  ])
  const pack = 'On the pack, e.g. 200 mg. Not your dose amount.'
  for (const type of [null, 'tablet', 'capsule', 'suppository', 'ovule'] as const)
    assert.equal(strengthHelp(type), pack)
  assert.equal(strengthHelp('liquid'), 'On the bottle, e.g. 250 mg/5 ml. Not your dose amount.')
  assert.equal(
    strengthHelp('inhaler'),
    'On the inhaler, e.g. 100 mcg per puff. Not your dose amount.',
  )
  assert.equal(strengthHelp('drops'), 'On the bottle, e.g. 0.5%. Not your dose amount.')
  assert.equal(strengthHelp('spray'), 'On the bottle, e.g. 5% or 1 mg/ml. Not your dose amount.')
  const types = ['tablet', 'capsule', 'liquid', 'inhaler', 'drops', 'suppository', 'ovule', 'spray']
  assert.deepEqual(writableMedicineTypes, types)
  for (const type of types) {
    assert.equal(isMedicineType(type), true)
    assert.equal(isWritableMedicineType(type), true)
  }
  for (const type of ['ml', 'puff', 'drop', 'injection', 'unknown', '', null]) {
    assert.equal(isMedicineType(type), false)
    assert.equal(isWritableMedicineType(type), false)
  }
  assert.equal(medicineTypeLabel('liquid'), 'Liquid')
  assert.equal(medicineTypeLabel('inhaler'), 'Inhaler')
  assert.equal(medicineTypeLabel('drops'), 'Drops')
})

test('quantity text parses decimals, commas and halves, and keeps blank apart from zero', () => {
  assert.equal(parseQuantity(''), null)
  assert.equal(parseQuantity('   '), null)
  assert.equal(parseQuantity('0'), 0)
  assert.equal(parseQuantity('1.5'), 1.5)
  assert.equal(parseQuantity('1,5'), 1.5)
  assert.equal(parseQuantity('0,3'), 0.3)
  assert.equal(parseQuantity('1½'), 1.5)
  assert.equal(parseQuantity('½'), 0.5)
  assert.equal(parseQuantity('.5'), 0.5)
  assert.ok(Number.isNaN(parseQuantity('two')))
  assert.ok(Number.isNaN(parseQuantity('-1')))
  assert.ok(Number.isNaN(parseQuantity('1e2')))
})

test('every amount label joins number and unit with a no-break space', () => {
  assert.equal(quantityLabel(0.5, 'tablet'), `½${nbsp}tablet`)
  assert.equal(quantityLabel(1, 'tablet'), `1${nbsp}tablet`)
  assert.equal(quantityLabel(1.5, 'tablet'), `1½${nbsp}tablets`)
  assert.equal(quantityLabel(1, 'capsule'), `1${nbsp}capsule`)
  assert.equal(quantityLabel(2, 'capsule'), `2${nbsp}capsules`)
  for (const [value, text] of [
    [0.1, '0.1'],
    [0.3, '0.3'],
    [0.5, '0.5'],
    [1, '1'],
    [1.5, '1.5'],
    [12, '12'],
  ] as const)
    assert.equal(quantityLabel(value, 'liquid'), `${text}${nbsp}ml`)
  assert.equal(unitName(null, 'liquid'), 'ml')
  assert.equal(unitName(null, 'tablet'), 'tablets')
  assert.equal(formatQuantity(0.5, 'liquid'), '0.5')
  assert.equal(formatQuantity(0.5, 'tablet'), '½')
})

test('rules: steps, minimums and new dose amounts per Type', () => {
  assert.deepEqual(quantityRule('tablet'), { step: 0.5, min: 0.5, initial: '1' })
  assert.deepEqual(quantityRule('capsule'), { step: 1, min: 1, initial: '1' })
  assert.deepEqual(quantityRule('liquid'), { step: 0.1, min: 0.1, initial: '1' })
  assert.deepEqual(quantityRule('inhaler'), { step: 1, min: 1, initial: '1' })
  assert.deepEqual(quantityRule('drops'), { step: 1, min: 1, initial: '1' })
})

test('stepping snaps to the grid, never below the minimum, and starts there from blank', () => {
  assert.equal(stepQuantity('1', 'tablet', 1), '1½')
  assert.equal(stepQuantity('1½', 'tablet', -1), '1')
  assert.equal(stepQuantity('½', 'tablet', -1), '½')
  assert.equal(stepQuantity('2', 'capsule', 1), '3')
  assert.equal(stepQuantity('1', 'capsule', -1), '1')
  assert.equal(stepQuantity('', 'tablet', 1), '½')
  assert.equal(stepQuantity('abc', 'capsule', -1), '1')
  assert.equal(stepQuantity('1.2', 'tablet', 1), '1½')
  assert.equal(stepQuantity('1.2', 'tablet', -1), '1')
  assert.equal(stepQuantity('1.5', 'capsule', 1), '2')
  // #582: catches Liquid presses moving by the 0.1 ml typing grid instead of whole ml.
  let liquid = '1'
  for (let press = 0; press < 4; press++) liquid = stepQuantity(liquid, 'liquid', 1)
  assert.equal(liquid, '5')
  assert.equal(stepQuantity('2', 'liquid', -1), '1')
  assert.equal(stepQuantity('1.4', 'liquid', 1), '2')
  assert.equal(stepQuantity('1,4', 'liquid', -1), '1')
  assert.equal(stepQuantity('0.7', 'liquid', 1), '1')
  assert.equal(stepQuantity('0.7', 'liquid', -1), '0.1')
  assert.equal(stepQuantity('1.25', 'liquid', 1), '2')
  assert.equal(stepQuantity('1', 'liquid', -1), '0.1')
  assert.equal(stepQuantity('1', 'liquid', -1, true), '0')
  assert.equal(stepQuantity('0.1', 'liquid', -1), '0.1')
  assert.equal(stepQuantity('0.1', 'liquid', 1), '1')
  assert.equal(stepQuantity('', 'liquid', 1), '1')
  assert.equal(stepQuantity('', 'liquid', -1), '1')
})

test('Tablet and Capsule validation keeps its safe halves and errors', () => {
  for (const value of [null, '1', 0, -1, NaN, Infinity, 0.25, 4503599627370496])
    assert.equal(isDoseQuantity(value), false)
  assert.equal(isDoseQuantity(4503599627370495.5), true)
  assert.equal(isQuantityFor(4503599627370495.5, 'capsule'), false)
  assert.equal(isQuantityFor(4503599627370495, 'capsule'), true)
  for (const text of ['1,5', '1½', '½']) assert.equal(quantityProblem(text, 'tablet'), null)
  assert.equal(quantityProblem('', 'tablet'), 'Enter a quantity.')
  assert.equal(quantityProblem('0', 'tablet'), 'Use ½ tablet or more.')
  assert.equal(quantityProblem('0.25', 'tablet'), 'Use whole or half tablets.')
  assert.equal(quantityProblem('4503599627370496', 'tablet'), 'Enter a smaller quantity.')
  assert.equal(quantityProblem('0', 'capsule'), 'Use 1 capsule or more.')
  assert.equal(quantityProblem('1.5', 'capsule'), 'Use whole capsules.')
  assert.equal(quantityProblem('4503599627370496', 'capsule'), 'Enter a smaller quantity.')
})

test('Liquid validation: tenths of ml with the #265 errors', () => {
  for (const text of ['0.1', '0.3', '0,5', '1.5', '12.7'])
    assert.equal(quantityProblem(text, 'liquid'), null)
  for (const value of [0.1, 0.3, 0.5, 0.7, 1.5, 900719925474099])
    assert.equal(isQuantityFor(value, 'liquid'), true)
  for (const value of [0, -0.1, 0.05, 1.25, 900719925474100, NaN, '0.5'])
    assert.equal(isQuantityFor(value, 'liquid'), false)
  assert.equal(quantityProblem('', 'liquid'), 'Enter a quantity.')
  assert.equal(quantityProblem('0', 'liquid'), 'Use 0.1 ml or more.')
  assert.equal(quantityProblem('1.25', 'liquid'), 'Use steps of 0.1 ml, like 1.2 ml.')
  assert.equal(quantityProblem('0.05', 'liquid'), 'Use steps of 0.1 ml, like 1.2 ml.')
  assert.equal(quantityProblem('900719925474100', 'liquid'), 'Enter a smaller quantity.')
})

test('writes accept Liquid, Inhaler and Drops amounts and keep unsupported Types rejected', () => {
  assert.equal(isWritableQuantity(1, 'tablet'), true)
  assert.equal(isWritableQuantity(1.5, 'liquid'), true)
  assert.equal(isWritableQuantity(2, 'inhaler'), true)
  assert.equal(isWritableQuantity(3, 'drops'), true)
  for (const type of ['inhaler', 'drops'])
    for (const value of [0.5, 1.5, 0, -1]) assert.equal(isWritableQuantity(value, type), false)
  for (const type of ['injection', 'puff', 'drop', 'unknown'])
    assert.equal(isWritableQuantity(1, type), false)
  assert.equal(isWritableQuantity(1, undefined), false)
  assert.equal(isDoseQuantity(0.3), true)
  assert.equal(isDoseQuantity(0.3, 'read'), true)
  assert.equal(isDoseQuantity(1.25, 'read'), false)
})

test.each([
  ['inhaler', 'puff', 'puffs'],
  ['drops', 'drop', 'drops'],
  ['suppository', 'suppository', 'suppositories'],
  ['ovule', 'ovule', 'ovules'],
  ['spray', 'spray', 'sprays'],
] as const)(
  '%s: whole %s amounts from 1 with unit-specific wording and errors',
  (type, unit, plural) => {
    assert.deepEqual(quantityRule(type), { step: 1, min: 1, initial: '1' })
    assert.equal(quantityLabel(1, type), `1${nbsp}${unit}`)
    assert.equal(quantityLabel(2, type), `2${nbsp}${plural}`)
    assert.equal(quantityLabel(12, type), `12${nbsp}${plural}`)
    assert.equal(unitName(null, type), plural)
    assert.equal(formatQuantity(3, type), '3')
    assert.equal(stepQuantity('1', type, -1), '1')
    assert.equal(stepQuantity('1', type, 1), '2')
    assert.equal(stepQuantity('1.5', type, 1), '2')
    assert.equal(stepQuantity('1.5', type, -1), '1')
    assert.equal(stepQuantity('', type, 1), '1')
    for (const text of ['1', '2', '12']) assert.equal(quantityProblem(text, type), null)
    for (const value of [1, 2, 12, Number.MAX_SAFE_INTEGER / 2 - 0.5])
      assert.equal(isQuantityFor(value, type), true)
    for (const value of [0, -1, 0.5, 1.5, 2.25, Number.MAX_SAFE_INTEGER, Number.NaN, '1'])
      assert.equal(isQuantityFor(value, type), false)
    assert.equal(quantityProblem('', type), 'Enter a quantity.')
    assert.equal(quantityProblem('0', type), `Use 1 ${unit} or more.`)
    assert.equal(quantityProblem('-1', type), `Use 1 ${unit} or more.`)
    assert.equal(quantityProblem('1.5', type), `Use whole ${plural}.`)
    assert.equal(quantityProblem('0.5', type), `Use whole ${plural}.`)
    assert.equal(quantityProblem('2,5', type), `Use whole ${plural}.`)
    assert.equal(
      quantityProblem(String(Number.MAX_SAFE_INTEGER), type),
      'Enter a smaller quantity.',
    )
  },
)

test('the approved puff and drop errors (#265)', () => {
  assert.equal(quantityProblem('1.5', 'inhaler'), 'Use whole puffs.')
  assert.equal(quantityProblem('0', 'inhaler'), 'Use 1 puff or more.')
  assert.equal(quantityProblem('1.5', 'drops'), 'Use whole drops.')
  assert.equal(quantityProblem('0', 'drops'), 'Use 1 drop or more.')
})

// Regression: zero reading "0 tablet left", or ml pluralizing.
test('stock counts read "<number> <unit> left" with the plural at zero and above one', () => {
  assert.equal(stockLeft(24, 'tablet'), '24 tablets left')
  assert.equal(stockLeft(12.5, 'tablet'), '12½ tablets left')
  assert.equal(stockLeft(0, 'tablet'), '0 tablets left')
  assert.equal(stockLeft(1, 'capsule'), '1 capsule left')
  assert.equal(stockLeft(0.5, 'tablet'), '½ tablet left')
  assert.equal(stockLeft(150, 'liquid'), '150 ml left')
  assert.equal(stockLeft(0, 'liquid'), '0 ml left')
})
