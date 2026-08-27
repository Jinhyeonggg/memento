import { SILENT_MP3 } from './silent-audio'
import type { MemeDef } from './types'

/** Safari에만 있는 AudioSession API (표준화 진행 중) */
interface AudioSessionLike extends EventTarget {
  type: string
  state?: string
}

/** 밈 오디오(WebAudio 버퍼) + 신스 효과음.
 *  버퍼 키: `${memeId}:short`(짧은 클립), `${memeId}:full`(전체 클립, 선택) */
export class AudioEngine {
  private ctx: AudioContext
  private buffers = new Map<string, AudioBuffer>()
  private current: AudioBufferSourceNode | null = null
  /** iOS 무음 스위치를 넘기려고 계속 틀어 두는 무음 오디오 */
  private silent: HTMLAudioElement | null = null

  constructor() {
    this.ctx = new AudioContext()
    this.watchInterruptions()
  }

  private get audioSession(): AudioSessionLike | undefined {
    return (navigator as Navigator & { audioSession?: AudioSessionLike }).audioSession
  }

  /** 전화·알림·앱 전환 뒤에 오디오가 멈춘 채로 남지 않도록 되살립니다.
   *  iOS는 화면을 벗어나면 AudioContext 를 interrupted/suspended 로 내리고
   *  돌아와도 자동으로 켜주지 않습니다. */
  private watchInterruptions(): void {
    const revive = (): void => {
      if (this.ctx.state !== 'running') void this.ctx.resume()
      // 무음 오디오도 같이 멈췄을 수 있어 다시 틀어줍니다
      if (this.silent?.paused) void this.silent.play().catch(() => {})
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) revive()
    })
    window.addEventListener('pageshow', revive)
    window.addEventListener('focus', revive)
    // 화면을 만질 때마다 한 번 더 확인 (전화를 받고 돌아온 경우 등)
    document.addEventListener('pointerdown', revive, { passive: true })
    this.audioSession?.addEventListener('statechange', revive)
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

  /** 자동재생 제한 해제 + 무음 스위치 대응. 반드시 사용자 탭 안에서 호출해야 합니다.
   *
   *  아이폰 왼쪽 무음 스위치를 내리면 Web Audio 소리가 안 납니다(HTML 오디오는 납니다).
   *  그래서 이 게임을 "미디어 재생"이라고 선언해 스위치를 무시하게 만듭니다.
   *  - Safari: AudioSession API 로 선언 (정식 방법)
   *  - 그 외/예전 iOS: 무음 오디오를 계속 틀어 두면 미디어 채널로 넘어갑니다 */
  unlock(): void {
    void this.ctx.resume()

    const session = this.audioSession
    if (session) {
      try {
        session.type = 'playback'
        return
      } catch {
        /* 값을 못 넣으면 아래 무음 오디오로 넘어갑니다 */
      }
    }

    if (!this.silent) {
      this.silent = new Audio(SILENT_MP3)
      this.silent.loop = true
      this.silent.setAttribute('playsinline', '')
    }
    void this.silent.play().catch(() => {
      /* 막히면 무음 스위치 상태에서만 소리가 안 날 뿐, 게임은 그대로 동작합니다 */
    })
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

  /** 음 하나 예약 */
  private tone(
    freq: number,
    at: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    dest: AudioNode,
  ): void {
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.type = type
    o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(vol, at + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    o.connect(g)
    g.connect(dest)
    o.start(at)
    o.stop(at + dur + 0.05)
  }

  /** 뽕짝 신스 효과음 */
  sfx(name: 'flip' | 'tap' | 'fail' | 'clear' | 'start' | 'test'): void {
    void this.ctx.resume()
    // [주파수, 길이, 파형, 볼륨]
    const table: Record<string, Array<[number, number, OscillatorType, number]>> = {
      flip: [[880, 0.06, 'triangle', 0.1]], // 소리 카드
      tap: [[1320, 0.035, 'triangle', 0.055]], // 짤 카드 — 가볍고 짧게
      fail: [
        [220, 0.1, 'sawtooth', 0.1],
        [180, 0.12, 'sawtooth', 0.1],
      ],
      start: [
        [392, 0.07, 'square', 0.09],
        [523, 0.07, 'square', 0.09],
        [784, 0.22, 'square', 0.1],
      ],
      test: [
        [784, 0.16, 'square', 0.13],
        [1046, 0.3, 'square', 0.13],
      ],
      clear: [
        [523, 0.09, 'square', 0.1],
        [659, 0.09, 'square', 0.1],
        [784, 0.09, 'square', 0.1],
        [1046, 0.22, 'square', 0.1],
      ],
    }
    let at = this.ctx.currentTime
    for (const [f, d, type, vol] of table[name]) {
      this.tone(f, at, d, type, vol, this.ctx.destination)
      at += d
    }
  }

  // ── 타이틀 배경음악 (8비트 루프, 파일 없이 합성) ──
  private static readonly BGM = [
    { bass: 130.81, mel: [329.63, 0, 392.0, 0, 523.25, 0, 392.0, 0] }, // C
    { bass: 110.0, mel: [329.63, 0, 440.0, 0, 523.25, 0, 440.0, 0] }, // Am
    { bass: 87.31, mel: [349.23, 0, 440.0, 0, 523.25, 0, 440.0, 0] }, // F
    { bass: 98.0, mel: [293.66, 0, 392.0, 0, 493.88, 0, 392.0, 0] }, // G
  ]
  private bgmGain: GainNode | null = null
  private bgmTimer = 0

  get bgmPlaying(): boolean {
    return this.bgmGain !== null
  }

  /** 타이틀에서만 도는 루프. 게임이 시작되면 끕니다 (밈 소리를 가리지 않게) */
  startBgm(): void {
    if (this.bgmGain) return
    void this.ctx.resume()
    const out = this.ctx.createGain()
    out.gain.value = 0.05
    out.connect(this.ctx.destination)
    this.bgmGain = out

    const STEP = 0.25
    const BAR = STEP * 8
    const LOOP = BAR * AudioEngine.BGM.length
    let nextAt = this.ctx.currentTime + 0.1

    const schedule = (): void => {
      if (!this.bgmGain) return
      AudioEngine.BGM.forEach((bar, i) => {
        const at = nextAt + i * BAR
        this.tone(bar.bass, at, BAR * 0.9, 'triangle', 0.5, out)
        bar.mel.forEach((f, n) => {
          if (f) this.tone(f, at + n * STEP, STEP * 0.8, 'square', 0.3, out)
        })
      })
      nextAt += LOOP
      this.bgmTimer = window.setTimeout(schedule, LOOP * 1000 - 250)
    }
    schedule()
  }

  stopBgm(): void {
    clearTimeout(this.bgmTimer)
    this.bgmTimer = 0
    const out = this.bgmGain
    if (!out) return
    this.bgmGain = null
    out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08)   // 뚝 끊지 않게
    setTimeout(() => out.disconnect(), 800)
  }
}
