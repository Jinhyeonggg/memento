import type { MemeDef } from './types'

/** 밈 오디오(WebAudio 버퍼) + 신스 효과음.
 *  버퍼 키: `${memeId}:short`(짧은 클립), `${memeId}:full`(전체 클립, 선택) */
export class AudioEngine {
  private ctx: AudioContext
  private buffers = new Map<string, AudioBuffer>()
  private current: AudioBufferSourceNode | null = null

  constructor() {
    this.ctx = new AudioContext()
  }

  /** 모든 밈 클립을 미리 디코딩 (suspended 상태에서도 가능) */
  async loadMemes(memes: MemeDef[]): Promise<void> {
    const jobs: Array<Promise<void>> = []
    for (const m of memes) {
      jobs.push(this.loadOne(`${m.id}:short`, m.audioShort))
      if (m.audioFull) jobs.push(this.loadOne(`${m.id}:full`, m.audioFull))
    }
    await Promise.all(jobs)
  }

  private async loadOne(key: string, url: string): Promise<void> {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`오디오 로드 실패: ${url}`)
    const buf = await this.ctx.decodeAudioData(await res.arrayBuffer())
    this.buffers.set(key, buf)
  }

  has(key: string): boolean {
    return this.buffers.has(key)
  }

  /** 지금 밈 클립이 재생 중인지 */
  get playing(): boolean {
    return this.current !== null
  }

  /** iOS/안드로이드 자동재생 제한 해제 — 반드시 사용자 탭 안에서 호출 */
  unlock(): void {
    void this.ctx.resume()
  }

  /** 클립 재생. onEnded는 끝까지 재생됐을 때만 호출 (stop으로 끊으면 호출 안 됨) */
  play(key: string, onEnded?: () => void): void {
    const buf = this.buffers.get(key)
    if (!buf) {
      onEnded?.()
      return
    }
    this.stop()
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.connect(this.ctx.destination)
    if (onEnded) {
      src.onended = () => {
        if (this.current === src) this.current = null
        onEnded()
      }
    }
    src.start(0)
    this.current = src
  }

  stop(): void {
    if (this.current) {
      this.current.onended = null
      try {
        this.current.stop()
      } catch {
        /* 이미 정지된 소스 */
      }
      this.current = null
    }
  }

  /** 뽕짝 신스 효과음 */
  sfx(name: 'flip' | 'fail' | 'clear'): void {
    const t = this.ctx.currentTime
    const notes: Array<{ f: number; d: number; type: OscillatorType }> =
      name === 'flip'
        ? [{ f: 880, d: 0.06, type: 'triangle' }]
        : name === 'fail'
          ? [
              { f: 220, d: 0.1, type: 'sawtooth' },
              { f: 180, d: 0.12, type: 'sawtooth' },
            ]
          : [
              { f: 523, d: 0.09, type: 'square' },
              { f: 659, d: 0.09, type: 'square' },
              { f: 784, d: 0.09, type: 'square' },
              { f: 1046, d: 0.22, type: 'square' },
            ]
    let at = t
    for (const n of notes) {
      const o = this.ctx.createOscillator()
      const g = this.ctx.createGain()
      o.type = n.type
      o.frequency.value = n.f
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(0.1, at + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, at + n.d)
      o.connect(g)
      g.connect(this.ctx.destination)
      o.start(at)
      o.stop(at + n.d + 0.05)
      at += n.d
    }
  }
}
