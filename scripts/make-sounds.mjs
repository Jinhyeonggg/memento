// 효과음·배경음악을 mp3 파일로 만듭니다.  실행: npm run sounds
//
// 왜 파일로 만드나: iOS 화면 녹화가 Web Audio(오실레이터)로 낸 소리를 담지 못합니다.
// HTML 오디오 태그로 재생해야 녹화에 들어가서, 미리 만들어 둔 파일을 씁니다.
import { execFileSync } from 'node:child_process'
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = join(import.meta.dirname, '..', 'public', 'assets', 'sfx')
mkdirSync(OUT, { recursive: true })

const RATE = 44100

// ── 파형 ──────────────────────────────────────────────
const wave = {
  square: (p) => (Math.sin(p) >= 0 ? 1 : -1),
  triangle: (p) => (2 / Math.PI) * Math.asin(Math.sin(p)),
  sawtooth: (p) => {
    const x = p / (2 * Math.PI)
    return 2 * (x - Math.floor(x + 0.5))
  },
}

/** 음 하나를 버퍼에 더합니다. Web Audio 쪽 감쇠 곡선과 같은 느낌으로 맞췄습니다. */
function addTone(buf, { freq, at, dur, type, vol }) {
  const start = Math.floor(at * RATE)
  const len = Math.floor(dur * RATE)
  const decay = 6.9 / dur // 끝에서 거의 0이 되도록
  for (let i = 0; i < len; i++) {
    const n = start + i
    if (n >= buf.length) break
    const t = i / RATE
    const attack = Math.min(1, t / 0.015)
    buf[n] += wave[type]((2 * Math.PI * freq * i) / RATE) * vol * attack * Math.exp(-decay * t)
  }
}

function render(notes, total) {
  const buf = new Float32Array(Math.ceil(total * RATE))
  for (const n of notes) addTone(buf, n)
  // 클리핑 방지
  let peak = 0
  for (const v of buf) peak = Math.max(peak, Math.abs(v))
  if (peak > 0.95) for (let i = 0; i < buf.length; i++) buf[i] *= 0.95 / peak
  return buf
}

function writeWav(path, samples) {
  const dataLen = samples.length * 2
  const buf = Buffer.alloc(44 + dataLen)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataLen, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(RATE, 24)
  buf.writeUInt32LE(RATE * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataLen, 40)
  samples.forEach((s, i) => {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s * 32767))), 44 + i * 2)
  })
  writeFileSync(path, buf)
}

/** [주파수, 길이, 파형, 볼륨] 을 이어 붙인 짧은 효과음 */
function seq(steps) {
  let at = 0
  const notes = []
  for (const [freq, dur, type, vol] of steps) {
    notes.push({ freq, at, dur, type, vol })
    at += dur
  }
  return { notes, total: at + 0.08 }
}

// ── 효과음 ────────────────────────────────────────────
const SFX = {
  flip: seq([[880, 0.06, 'triangle', 0.55]]), // 소리 카드
  tap: seq([[1320, 0.035, 'triangle', 0.32]]), // 짤 카드 — 가볍고 짧게
  fail: seq([
    [220, 0.1, 'sawtooth', 0.5],
    [180, 0.12, 'sawtooth', 0.5],
  ]),
  start: seq([
    [392, 0.07, 'square', 0.45],
    [523, 0.07, 'square', 0.45],
    [784, 0.22, 'square', 0.5],
  ]),
  test: seq([
    [784, 0.16, 'square', 0.6],
    [1046, 0.3, 'square', 0.6],
  ]),
  clear: seq([
    [523, 0.09, 'square', 0.5],
    [659, 0.09, 'square', 0.5],
    [784, 0.09, 'square', 0.5],
    [1046, 0.22, 'square', 0.55],
  ]),
}

// ── 배경음악: 8초 루프 (C - Am - F - G) ──────────────
const BGM_BARS = [
  { bass: 130.81, mel: [329.63, 0, 392.0, 0, 523.25, 0, 392.0, 0] },
  { bass: 110.0, mel: [329.63, 0, 440.0, 0, 523.25, 0, 440.0, 0] },
  { bass: 87.31, mel: [349.23, 0, 440.0, 0, 523.25, 0, 440.0, 0] },
  { bass: 98.0, mel: [293.66, 0, 392.0, 0, 493.88, 0, 392.0, 0] },
]
const STEP = 0.25
const BAR = STEP * 8

function bgm() {
  const notes = []
  BGM_BARS.forEach((bar, i) => {
    const at = i * BAR
    notes.push({ freq: bar.bass, at, dur: BAR * 0.9, type: 'triangle', vol: 0.35 })
    bar.mel.forEach((f, n) => {
      if (f) notes.push({ freq: f, at: at + n * STEP, dur: STEP * 0.8, type: 'square', vol: 0.2 })
    })
  })
  return { notes, total: BAR * BGM_BARS.length } // 딱 떨어지게 잘라 루프가 이어지도록
}

// ── 만들기 ────────────────────────────────────────────
const jobs = { ...SFX, bgm: bgm() }
for (const [name, { notes, total }] of Object.entries(jobs)) {
  const wav = join(OUT, `${name}.wav`)
  const mp3 = join(OUT, `${name}.mp3`)
  writeWav(wav, render(notes, total))
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '96k', mp3])
  unlinkSync(wav)
  console.log(`  ${name}.mp3  ${total.toFixed(2)}초`)
}
console.log(`효과음 ${Object.keys(jobs).length}개 생성 → ${OUT}`)
