import type { Game, Level, Session } from './types'

export interface CoinPolicy { base: number; per_correct: number; counted_correct: number; perfect: number; maximum: number; daily_cap: number }
export interface CoinOverview { policy: CoinPolicy; earned_today: number; remaining_today: number; day: string; timezone: string }
export interface CoinStartOptions { use_pet_buffs?: boolean; mode?: 'timed_practice' }
interface CoinRoundContext {
  client_id?: string
  mode?: 'timed_practice'
  deadline_at?: string
  duration_bonus_seconds?: number
  pet_gold_bonus_max?: number
}
export interface CoinTicket extends CoinOverview, CoinRoundContext { id: string }
export interface CoinResult extends CoinOverview, CoinRoundContext {
  receipt: string
  status: 'awarded' | 'capped' | 'daily_cap' | 'quit' | 'expired' | 'insufficient' | 'superseded' | 'practice'
  pet_gold_bonus?: number
  coins: number; balance: number; transaction_id?: number
  breakdown: { base?: number; correct?: number; perfect?: number; capped?: number }
}
export interface CoinFinish { correct: number; mistakes: number; elapsed_ms: number; reason: NonNullable<Session['reason']>; client_id?: string }
interface Pending { receipt: string; body: CoinFinish }
export interface CoinTransport {
  start: (body: CoinStartOptions & { user_id: number; client_id: string; game: Game; level: Level }) => Promise<CoinTicket>
  finish: (receipt: string, body: CoinFinish) => Promise<CoinResult>
}
export interface CoinStorage { get: () => Promise<string | null>; set: (value: string) => Promise<void> }
export const coinStorageKey = (account: number) => `senpai-minigame-coins-v1:${account}`

/** Persist before sending. A lost reply is retried with the SAME server receipt.
 * Operations are serialized to avoid overwriting another round's pending claim.
 * No optimistic minting, and no tokens stored with the pending counters.
 */
export class CoinClient {
  private serial: Promise<unknown> = Promise.resolve()
  private memory = new Map<string, Pending>()
  constructor(private account: number, private api: CoinTransport, private storage: CoinStorage) {}
  async start(session: Session, options?: CoinStartOptions) {
    const ticket = await this.api.start({ ...options, user_id: this.account, client_id: session.id, game: session.game, level: session.level })
    if ((ticket.client_id !== undefined || options?.use_pet_buffs || options?.mode) && ticket.client_id !== session.id) {
      throw Error('coin_round_conflict')
    }
    return ticket
  }
  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.serial.then(operation)
    this.serial = result.catch(() => undefined)
    return result
  }
  private async read(): Promise<Pending[]> {
    const raw = await this.storage.get()
    const data: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(data) || data.length > 100 || data.some(item => !item || typeof item.receipt !== 'string' || !item.body)) throw Error('coin_storage_invalid')
    for (const item of data as Pending[]) if (!this.memory.has(item.receipt)) this.memory.set(item.receipt, item)
    return [...this.memory.values()]
  }
  private async send(pending: Pending[], item: Pending): Promise<CoinResult> {
    const result = await this.api.finish(item.receipt, item.body)
    this.memory.delete(item.receipt)
    // A failed acknowledgement write can safely leave a stale receipt on disk:
    // replaying it returns the same transaction without granting more coins.
    try { await this.storage.set(JSON.stringify(pending.filter(value => value.receipt !== item.receipt))) } catch { /* confirmed by the server */ }
    return result
  }
  complete(ticket: CoinTicket, session: Session): Promise<CoinResult> {
    return this.exclusive(async () => {
      if (session.status !== 'finished' || !session.reason) throw Error('coin_round_unfinished')
      if (ticket.client_id !== undefined && ticket.client_id !== session.id) throw Error('coin_round_conflict')
      const pending = await this.read()
      let item = pending.find(value => value.receipt === ticket.id)
      if (!item) {
        item = { receipt: ticket.id, body: { correct: session.correct, mistakes: session.mistakes,
          elapsed_ms: Math.floor(session.elapsedMs), reason: session.reason,
          ...(ticket.client_id === undefined ? {} : { client_id: ticket.client_id }) } }
        if (pending.length >= 100) throw Error('coin_storage_full')
        pending.push(item)
        this.memory.set(item.receipt, item)
        // If storage is full, still try the server; keep the claim in memory on
        // network failure so the retry button works without reloading the app.
        try { await this.storage.set(JSON.stringify(pending)) } catch { /* best-effort offline durability */ }
      }
      return this.send(pending, item)
    })
  }
  retry(): Promise<CoinResult[]> {
    return this.exclusive(async () => {
      let pending = await this.read()
      const results: CoinResult[] = []
      for (const item of [...pending]) {
        results.push(await this.send(pending, item))
        pending = pending.filter(value => value.receipt !== item.receipt)
      }
      return results
    })
  }
}
