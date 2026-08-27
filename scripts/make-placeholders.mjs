// 임시 짤(SVG)·오디오(WAV) 생성기 — 실제 밈 파일을 받으면 public/assets/memes/ 를 교체하면 됩니다.
// 실행: npm run placeholders
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = join(import.meta.dirname, '..', 'public', 'assets', 'memes')
mkdirSync(OUT, { recursive: true })

// ── 밈별 플레이스홀더 정의: 서로 확실히 다른 멜로디 + 색 + 이모지 ──
const MEMES = [
  { id: 'meme01', emoji: '🗿', bg: '#FFD23E', notes: [523, 659, 784, 1046], motion: true },
  { id: 'meme02', emoji: '😤', bg: '#FF8A70', notes: [880, 740, 622, 523] },
  { id: 'meme03', emoji: '💵', bg: '#8ADB9E', notes: [440, 440, 440, 660] },
  { id: 'meme04', emoji: '🎲', bg: '#8FC7F2', notes: [392, 523, 392, 523, 659], motion: true },
  { id: 'meme05', emoji: '🫢', bg: '#E6B8F0', notes: [659, 587, 659, 587, 784] },
  { id: 'meme06', emoji: '👍', bg: '#FFC9DE', notes: [330, 415, 494, 330] },
  { id: 'meme07', emoji: '🐣', bg: '#C9E9FF', notes: [988, 784, 988, 784, 1175] },
  { id: 'meme08', emoji: '🙏', bg: '#FFE7A3', notes: [294, 370, 440, 587, 440] },
]

// ── WAV 신스 (22050Hz mono 16bit, 노트당 0.55초 → 총 2.2~2.75초) ──
const RATE = 22050
function synth(notes) {
  const noteDur = 0.55
  const total = Math.ceil(notes.length * noteDur * RATE)
  const samples = new Float32Array(total)
  notes.forEach((freq, i) => {
    const start = Math.floor(i * noteDur * RATE)
    const len = Math.floor(noteDur * RATE)
    for (let n = 0; n < len && start + n < total; n++) {
      const t = n / RATE
      const env = Math.min(1, t / 0.02) * Math.exp(-3.2 * t)
      // 사각파 느낌의 배음 섞기 (뽕짝 감성)
      const v =
        Math.sin(2 * Math.PI * freq * t) * 0.7 +
        Math.sin(2 * Math.PI * freq * 2 * t) * 0.2 +
        Math.sin(2 * Math.PI * freq * 3 * t) * 0.1
      samples[start + n] += v * env * 0.5
    }
  })
  return samples
}

function writeWav(path, samples) {
  const dataLen = samples.length * 2
  const buf = Buffer.alloc(44 + dataLen)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataLen, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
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

// ── 정지 SVG (카드용 짤) ──
function staticSvg({ emoji, bg, id }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${bg}"/>
  <circle cx="256" cy="230" r="150" fill="rgba(255,255,255,.55)"/>
  <text x="256" y="290" font-size="180" text-anchor="middle">${emoji}</text>
  <text x="256" y="450" font-size="40" text-anchor="middle" fill="#1B3D63"
    font-family="AppleSDGothicNeo, sans-serif" font-weight="bold">임시 짤 ${id.slice(-2)}</text>
</svg>`
}

// ── 애니메이션 SVG (매칭 연출용 움짤 — gif/mp4 재생 경로 테스트용) ──
function motionSvg({ emoji, bg }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${bg}"/>
  <g>
    <circle cx="256" cy="256" r="170" fill="rgba(255,255,255,.55)">
      <animate attributeName="r" values="170;190;170" dur="0.6s" repeatCount="indefinite"/>
    </circle>
    <text x="256" y="320" font-size="200" text-anchor="middle">${emoji}
      <animateTransform attributeName="transform" type="rotate"
        values="-8 256 256; 8 256 256; -8 256 256" dur="0.5s" repeatCount="indefinite"/>
    </text>
  </g>
</svg>`
}

for (const m of MEMES) {
  writeWav(join(OUT, `${m.id}.short.wav`), synth(m.notes.slice(0, 2))) // 매칭 전: 앞 2음만
  writeWav(join(OUT, `${m.id}.full.wav`), synth(m.notes)) // 매칭 후: 전체 멜로디
  writeFileSync(join(OUT, `${m.id}.svg`), staticSvg(m))
  if (m.motion) writeFileSync(join(OUT, `${m.id}.motion.svg`), motionSvg(m))
}
console.log(`생성 완료: ${MEMES.length}개 밈 플레이스홀더 → ${OUT}`)
