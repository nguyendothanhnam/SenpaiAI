import assert from 'node:assert/strict'
import test from 'node:test'
import axios, { type InternalAxiosRequestConfig } from 'axios'
import type { PetItem, PetShopData, PetState } from '../../frontend/src/features/pets/types'
import { availableFood, canUseFood, createPetsAPI, newInventoryMeal } from '../src/api/pets'

const day = '2026-12-20'
const food = { id: 'pumpkin_bites', kind: 'food', enabled: true, quantity: 2 } as PetItem
const inventory = { day, pet_enabled: true, items: [food] } as PetShopData
const state = { day, pet: { enabled: true, can_feed: true, fed_today: false } } as PetState

test('food in the bag stays visible after eating, while the server closes the daily meal', () => {
  assert.deepEqual(availableFood({ ...inventory, items: [food, { ...food, quantity: 0 }, { ...food, kind: 'outfit' }] }), [food])
  assert.equal(canUseFood(state, inventory, food), true)
  assert.equal(canUseFood({ ...state, pet: { ...state.pet!, can_feed: false, fed_today: true } }, inventory, food), false)
  assert.equal(canUseFood(state, { ...inventory, day: '2026-12-21' }, food), false)
  assert.equal(canUseFood(state, inventory, { ...food, enabled: false }), false)
  assert.equal(canUseFood(state, inventory, { ...food, quantity: 0 }), false)
})

test('inventory feeds use the signed-in account, item, server day and the same key on retry', async () => {
  const captured: InternalAxiosRequestConfig[] = []
  const api = createPetsAPI(axios.create({ adapter: async config => {
    captured.push(config)
    return { data: state, status: 200, statusText: 'OK', headers: {}, config }
  } }))
  const meal = newInventoryMeal(food.id, day)
  assert.match(meal.key, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
  assert.notEqual(newInventoryMeal(food.id, day).key, meal.key)
  await api.inventory(42)
  await api.feed(42, meal)
  await api.feed(42, meal)
  assert.equal(captured[0].url, '/pets/42/inventory')
  assert.equal(captured[1].url, '/pets/42/feed')
  assert.deepEqual(JSON.parse(captured[1].data), { item_id: food.id, day })
  assert.equal(captured[1].headers.get('Idempotency-Key'), meal.key)
  assert.equal(captured[2].headers.get('Idempotency-Key'), meal.key)
})
