import type { Card, MemeDef } from './types'

/** 밈 풀에서 pairs개를 무작위로 뽑아 짤 카드 + 소리 카드 셔플 덱을 만듭니다 (8개 → 16장) */
export function buildDeck(memes: MemeDef[], pairs: number): Card[] {
  const chosen = shuffle(memes).slice(0, Math.min(pairs, memes.length))
  const deck: Card[] = []
  for (const m of chosen) {
    deck.push({ memeId: m.id, kind: 'img' })
    deck.push({ memeId: m.id, kind: 'snd' })
  }
  return shuffle(deck)
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** 일시정지(매칭 연출) 구간을 빼고 재는 스톱워치. 첫 카드 탭에서 시작. */
export class Stopwatch {
  private startAt = 0
  private pausedTotal = 0
  private pauseAt = 0
  private running = false
  private paused = false

  start(): void {
    if (this.running) return
    this.running = true
    this.startAt = performance.now()
    this.pausedTotal = 0
    this.paused = false
  }

  pause(): void {
    if (!this.running || this.paused) return
    this.paused = true
    this.pauseAt = performance.now()
  }

  resume(): void {
    if (!this.running || !this.paused) return
    this.paused = false
    this.pausedTotal += performance.now() - this.pauseAt
  }

  /** 경과 초 */
  elapsed(): number {
    if (!this.running) return 0
    const until = this.paused ? this.pauseAt : performance.now()
    return (until - this.startAt - this.pausedTotal) / 1000
  }

  get started(): boolean {
    return this.running
  }

  reset(): void {
    this.running = false
    this.paused = false
    this.pausedTotal = 0
  }
}

export function formatTime(seconds: number): string {
  return (Math.round(seconds * 10) / 10).toFixed(1)
}
