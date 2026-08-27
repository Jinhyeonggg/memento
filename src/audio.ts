import type { MemeDef } from './types'

/** 게임의 모든 소리.
 *
 *  전부 HTML 오디오 태그로 재생합니다. Web Audio(오실레이터·버퍼)를 쓰면
 *  iOS 화면 녹화에 소리가 담기지 않고, 아이폰 무음 스위치에도 막힙니다.
 *  HTML 오디오는 둘 다 해당되지 않아서 녹화·무음 스위치 문제가 같이 풀립니다.
 *
 *  대신 iOS는 태그마다 사용자 조작이 있어야 재생을 허용하므로,
 *  첫 탭에서 모든 태그를 한 번씩 play/pause 해 미리 열어둡니다. */

const SFX_NAMES = ['flip', 'tap', 'fail', 'clear', 'start', 'test'] as const
export type SfxName = (typeof SFX_NAMES)[number]

const SFX_DIR = 'assets/sfx'
/** 태그가 준비되길 기다리는 최대 시간. iOS는 조작 전엔 안 받아오는 경우가 있어 넉넉히 넘어갑니다 */
const LOAD_TIMEOUT_MS = 6000

export class AudioEngine {
  /** 밈 클립. 키는 `${memeId}:short` / `${memeId}:full` */
  private clips = new Map<string, HTMLAudioElement>()
  private sfx_ = new Map<SfxName, HTMLAudioElement>()
  private bgmEl: HTMLAudioElement | null = null
  /** 지금 재생 중인 밈 클립 */
  private current: HTMLAudioElement | null = null
  private unlocked = false

  constructor() {
    for (const name of SFX_NAMES) {
      this.sfx_.set(name, this.make(`${SFX_DIR}/${name}.mp3`, name === 'clear' ? 0.7 : 0.6))
    }
    this.bgmEl = this.make(`${SFX_DIR}/bgm.mp3`, 0.32)
    this.bgmEl.loop = true
    this.watchInterruptions()
  }

  private make(src: string, volume: number): HTMLAudioElement {
    const el = new Audio(src)
    el.preload = 'auto'
    el.volume = volume
    return el
  }

  private all(): HTMLAudioElement[] {
    const list = [...this.clips.values(), ...this.sfx_.values()]
    if (this.bgmEl) list.push(this.bgmEl)
    return list
  }

  /** 전화·알림·앱 전환에서 돌아왔을 때 배경음악이 멈춘 채 남지 않게 */
  private watchInterruptions(): void {
    const revive = (): void => {
      if (this.bgmWanted && this.bgmEl?.paused) void this.bgmEl.play().catch(() => {})
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) revive()
    })
    window.addEventListener('pageshow', revive)
  }

  /** 밈 클립 태그를 만들고 받아옵니다 */
  async loadMemes(memes: MemeDef[]): Promise<void> {
    const waits: Array<Promise<void>> = []
    for (const m of memes) {
      waits.push(this.add(`${m.id}:short`, m.audioShort))
      if (m.audioFull) waits.push(this.add(`${m.id}:full`, m.audioFull))
    }
    // 한 곡이라도 늦으면 통째로 막히지 않도록 시간 제한을 둡니다
    await Promise.race([
      Promise.all(waits),
      new Promise((r) => setTimeout(r, LOAD_TIMEOUT_MS)),
    ])
  }

  private add(key: string, src: string): Promise<void> {
    const el = this.make(src, 1)
    this.clips.set(key, el)
    return new Promise<void>((resolve) => {
      const done = (): void => resolve()
      el.addEventListener('canplaythrough', done, { once: true })
      el.addEventListener('error', done, { once: true })
      el.load()
    })
  }

  has(key: string): boolean {
    return this.clips.has(key)
  }

  get playing(): boolean {
    return this.current !== null && !this.current.paused
  }

  /** 반드시 사용자 탭 안에서 호출. 모든 태그의 재생 권한을 한 번에 엽니다 */
  unlock(): void {
    if (this.unlocked) return
    this.unlocked = true
    for (const el of this.all()) {
      const restore = el.volume
      el.volume = 0
      el.play()
        .then(() => {
          // 여는 사이에 배경음악을 켰다면 그건 멈추지 않습니다
          if (el === this.bgmEl && this.bgmWanted) {
            el.volume = restore
            return
          }
          el.pause()
          el.currentTime = 0
          el.volume = restore
        })
        .catch(() => {
          el.volume = restore
        })
    }
  }

  /** 지금 걸려 있는 ended 리스너를 떼는 함수 */
  private detach: (() => void) | null = null

  /** 클립 재생. onEnded 는 끝까지 재생됐을 때만 부릅니다 (stop 으로 끊으면 안 부름) */
  play(key: string, onEnded?: () => void): void {
    const el = this.clips.get(key)
    if (!el) {
      onEnded?.()
      return
    }
    this.stop()
    this.current = el
    if (onEnded) {
      const done = (): void => {
        this.detach?.()
        if (this.current === el) this.current = null
        onEnded()
      }
      el.addEventListener('ended', done)
      this.detach = () => {
        el.removeEventListener('ended', done)
        this.detach = null
      }
    }
    try {
      el.currentTime = 0
    } catch {
      /* 아직 못 받아온 상태면 그대로 재생 */
    }
    void el.play().catch(() => {
      this.detach?.()
      onEnded?.()
    })
  }

  stop(): void {
    this.detach?.()
    const el = this.current
    this.current = null
    if (!el) return
    el.pause()
    try {
      el.currentTime = 0
    } catch {
      /* 무시 */
    }
  }

  sfx(name: SfxName): void {
    const el = this.sfx_.get(name)
    if (!el) return
    try {
      el.currentTime = 0
      void el.play().catch(() => {})
    } catch {
      /* 아직 준비 전이면 그냥 넘어갑니다 */
    }
  }

  // ── 타이틀 배경음악 ──
  private bgmWanted = false

  get bgmPlaying(): boolean {
    return this.bgmWanted && !!this.bgmEl && !this.bgmEl.paused
  }

  startBgm(): void {
    if (!this.bgmEl || this.bgmWanted) return
    this.bgmWanted = true
    this.bgmEl.currentTime = 0
    void this.bgmEl.play().catch(() => {})
  }

  stopBgm(): void {
    this.bgmWanted = false
    const el = this.bgmEl
    if (!el || el.paused) return
    // 뚝 끊지 않고 살짝 줄이며 끕니다
    const from = el.volume
    const steps = 8
    let i = 0
    const fade = setInterval(() => {
      i++
      el.volume = Math.max(0, from * (1 - i / steps))
      if (i >= steps) {
        clearInterval(fade)
        el.pause()
        el.currentTime = 0
        el.volume = from
      }
    }, 40)
  }
}
