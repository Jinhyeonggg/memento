/* 밈 스튜디오 — 파형 위에서 소리 들으며 시작/끝 바를 맞추고 저장합니다. */
const $ = (sel) => document.querySelector(sel)
const fmt = (s) => {
  if (!Number.isFinite(s)) return '0.00'
  const m = Math.floor(s / 60)
  const r = s - m * 60
  return m > 0 ? `${m}:${r.toFixed(2).padStart(5, '0')}` : r.toFixed(2)
}

// ── 상태 ──────────────────────────────────────────────
const ctx = new AudioContext()
let state = { memes: [] }
let currentId = null
let buffer = null // 작업본 오디오 (AudioBuffer)
let duration = 0
let seg = { main: { start: 0, end: 0 }, preview: { start: 0, end: 0 } }
let activeSeg = 'main'
let activeHandle = 'start'
let posterTime = 0
// 크기 자르기 (0~1 비율). 영상과 짤을 따로 잡을 수 있습니다.
let crops = { video: { x: 0, y: 0, w: 1, h: 1 }, poster: { x: 0, y: 0, w: 1, h: 1 } }
// 'full' | 'free' | 가로세로비 문자열, 짤은 'follow'(영상과 같게)도 가능
let cropModes = { video: 'full', poster: 'follow' }
let cropTarget = 'video'
let vw = 0
let vh = 0

const el = {
  list: $('#meme-list'),
  pool: $('#pool'),
  url: $('#in-url'),
  start: $('#in-start'),
  end: $('#in-end'),
  grab: $('#btn-grab'),
  vidInfo: $('#vid-info'),
  log: $('#log'),
  stepTrim: $('#step-trim'),
  stepSave: $('#step-save'),
  video: $('#video'),
  stage: $('#video-stage'),
  cropBox: $('#crop-box'),
  cropGhost: $('#crop-ghost'),
  cropInfo: $('#crop-info'),
  ratioFollow: $('#ratio-follow'),
  savePoster: $('#btn-save-poster'),
  wrap: $('#wave-wrap'),
  wave: $('#wave'),
  waveLoading: $('#wave-loading'),
  regionMain: $('#region-main'),
  regionPreview: $('#region-preview'),
  hStart: $('#handle-start'),
  hEnd: $('#handle-end'),
  playhead: $('#playhead'),
  loop: $('#btn-loop'),
  playAll: $('#btn-play-all'),
  scrubOn: $('#chk-scrub'),
  segDur: $('#seg-dur'),
  numStart: $('#num-start'),
  numEnd: $('#num-end'),
  id: $('#in-id'),
  name: $('#in-name'),
  caption: $('#in-caption'),
  useVideo: $('#chk-video'),
  save: $('#btn-save'),
  status: $('#status'),
  poster: $('#poster-canvas'),
  posterBtn: $('#btn-poster'),
  posterTime: $('#poster-time'),
}

// ── 목록 ──────────────────────────────────────────────
async function loadState() {
  state = await (await fetch('/api/state')).json()
  el.pool.innerHTML = `밈 <b>${state.memes.length}</b>개 · 한 판에 8개가 무작위로 나옵니다`
  el.list.innerHTML = ''
  for (const m of state.memes) {
    const li = document.createElement('li')
    li.className = m.id === currentId ? 'active' : ''
    const hasVideo = Boolean(m.video)
    li.innerHTML = `
      <img src="/${m.image}?t=${Date.now()}" alt="" onerror="this.style.visibility='hidden'">
      <span class="meta">
        <span class="nm">${m.name || m.id}</span>
        <span class="sub">${m.id}</span>
      </span>
      <span class="flags">
        <span class="flag ${hasVideo ? 'on' : ''}">영상</span>
        <span class="flag ${m.hasWork ? 'on' : ''}">작업본</span>
      </span>`
    li.addEventListener('click', () => select(m.id))
    el.list.appendChild(li)
  }
}

function nextId() {
  const used = new Set(state.memes.map((m) => m.id))
  for (let i = 1; i < 100; i++) {
    const id = `meme${String(i).padStart(2, '0')}`
    if (!used.has(id)) return id
  }
  return `meme${Date.now()}`
}

async function select(id) {
  stopAll()
  currentId = id
  const m = state.memes.find((x) => x.id === id)
  el.id.value = id
  el.name.value = m?.name ?? ''
  el.caption.value = m?.caption ?? ''
  el.useVideo.checked = m ? Boolean(m.video) : true
  const edit = m?.edit ?? null
  el.url.value = edit?.url ?? ''
  el.start.value = edit?.grabStart ?? ''
  el.end.value = edit?.grabEnd ?? ''
  el.status.textContent = ''
  el.status.className = 'status'
  el.vidInfo.textContent = ''
  srcDuration = 0
  probedUrl = ''
  await loadState()
  if (m?.hasWork) await loadWork(id, edit)
  else {
    el.stepTrim.hidden = true
    el.stepSave.hidden = true
  }
}

// ── 작업본 불러오기 (영상 + 파형) ────────────────────────
async function loadWork(id, edit) {
  const src = `/work/${id}.mp4?t=${Date.now()}`
  el.stepTrim.hidden = false
  el.stepSave.hidden = false
  el.waveLoading.hidden = false
  el.waveLoading.textContent = '파형 그리는 중…'
  buffer = null

  el.video.src = src
  await new Promise((r) => {
    el.video.onloadedmetadata = r
    el.video.onerror = r
  })
  // 무대를 실제 영상 비율로 맞춰야 크롭 좌표가 어긋나지 않습니다
  vw = el.video.videoWidth
  vh = el.video.videoHeight
  el.stage.style.aspectRatio = vw && vh ? `${vw} / ${vh}` : '16 / 9'
  restoreCrop(edit)

  try {
    const res = await fetch(src)
    buffer = await ctx.decodeAudioData(await res.arrayBuffer())
    duration = buffer.duration
  } catch (e) {
    el.waveLoading.textContent = `오디오를 읽지 못했습니다: ${e.message}`
    return
  }

  seg.main = edit?.main ?? { start: 0, end: duration }
  seg.preview = edit?.preview ?? { start: 0, end: Math.min(1.5, duration) }
  clampAll()
  posterTime = edit?.posterTime ?? Math.min(seg.main.start + 0.3, duration)

  drawWave()
  el.waveLoading.hidden = true
  syncUI()
  // 짤 미리보기 첫 장면 잡기 (이미 그 위치면 seeked가 안 오므로 타이머로도 한 번 더)
  el.video.currentTime = posterTime
  const grab = () => {
    el.video.onseeked = null
    clearTimeout(grabTimer)
    capturePoster()
  }
  const grabTimer = setTimeout(grab, 600)
  el.video.onseeked = grab
}

// ── 파형 ──────────────────────────────────────────────
function drawWave() {
  if (!buffer) return
  const dpr = window.devicePixelRatio || 1
  const w = Math.floor(el.wrap.clientWidth * dpr)
  const h = Math.floor(el.wrap.clientHeight * dpr)
  el.wave.width = w
  el.wave.height = h
  const g = el.wave.getContext('2d')
  g.clearRect(0, 0, w, h)

  const data = buffer.getChannelData(0)
  const step = data.length / w
  const mid = h / 2

  g.strokeStyle = '#313b4a'
  g.lineWidth = dpr
  g.beginPath()
  g.moveTo(0, mid)
  g.lineTo(w, mid)
  g.stroke()

  // 픽셀 열마다 최소/최대를 뽑고, 조용한 클립도 보이도록 최대치에 맞춰 키웁니다
  const cols = []
  let peak = 0
  for (let x = 0; x < w; x++) {
    let min = 1
    let max = -1
    const from = Math.floor(x * step)
    const to = Math.min(Math.floor((x + 1) * step), data.length)
    for (let i = from; i < to; i++) {
      const v = data[i]
      if (v < min) min = v
      if (v > max) max = v
    }
    if (min > max) {
      cols.push(null)
      continue
    }
    peak = Math.max(peak, Math.abs(min), Math.abs(max))
    cols.push([min, max])
  }
  const gain = peak > 0.001 ? 0.95 / peak : 1

  g.fillStyle = '#5d7a99'
  for (let x = 0; x < w; x++) {
    const c = cols[x]
    if (!c) continue
    const y1 = mid - Math.max(-1, c[1] * gain) * mid
    const y2 = mid - Math.max(-1, Math.min(1, c[0] * gain)) * mid
    g.fillRect(x, y1, Math.max(1, dpr), Math.max(dpr, y2 - y1))
  }
}

// ── 구간/핸들 UI ──────────────────────────────────────
const pct = (t) => `${(t / duration) * 100}%`

function clampSeg(s) {
  s.start = Math.max(0, Math.min(s.start, duration - 0.05))
  s.end = Math.max(s.start + 0.05, Math.min(s.end, duration))
}
function clampAll() {
  clampSeg(seg.main)
  clampSeg(seg.preview)
}

function syncUI() {
  if (!duration) return
  el.regionMain.style.left = pct(seg.main.start)
  el.regionMain.style.width = pct(seg.main.end - seg.main.start)
  el.regionPreview.style.left = pct(seg.preview.start)
  el.regionPreview.style.width = pct(seg.preview.end - seg.preview.start)

  const s = seg[activeSeg]
  el.hStart.style.left = pct(s.start)
  el.hEnd.style.left = pct(s.end)
  el.numStart.value = s.start.toFixed(2)
  el.numEnd.value = s.end.toFixed(2)
  el.numStart.max = duration.toFixed(2)
  el.numEnd.max = duration.toFixed(2)
  el.segDur.innerHTML = `${fmt(s.start)} → ${fmt(s.end)} · 길이 <b>${(s.end - s.start).toFixed(2)}초</b>`
  el.wrap.classList.toggle('seg-preview', activeSeg === 'preview')
  el.posterTime.textContent = `${fmt(posterTime)}`

  // 재생 중이면 반복 구간을 실시간으로 갈아끼웁니다
  if (loopSrc && loopSeg === activeSeg) {
    loopSrc.loopStart = s.start
    loopSrc.loopEnd = s.end
  }
}

function setSegTab(which) {
  activeSeg = which
  $('#tab-main').classList.toggle('active', which === 'main')
  $('#tab-preview').classList.toggle('active', which === 'preview')
  syncUI()
}
$('#tab-main').addEventListener('click', () => setSegTab('main'))
$('#tab-preview').addEventListener('click', () => setSegTab('preview'))

// 드래그
let dragging = null
const timeAt = (clientX) => {
  const r = el.wrap.getBoundingClientRect()
  return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration
}

function startDrag(which, e) {
  if (!duration) return
  dragging = which
  activeHandle = which
  ;(which === 'start' ? el.hStart : el.hEnd).classList.add('grabbed')
  try {
    el.wrap.setPointerCapture(e.pointerId)
  } catch {
    /* 포인터 캡처를 못 잡아도 드래그는 됩니다 */
  }
  e.preventDefault()
}
el.hStart.addEventListener('pointerdown', (e) => startDrag('start', e))
el.hEnd.addEventListener('pointerdown', (e) => startDrag('end', e))

el.wrap.addEventListener('pointerdown', (e) => {
  if (dragging || !duration) return
  // 빈 곳 클릭 = 영상 위치 이동 (짤 고를 때 씀)
  const t = timeAt(e.clientX)
  el.video.currentTime = t
  posterTime = t
  syncUI()
  scrub(t)
})

el.wrap.addEventListener('pointermove', (e) => {
  if (!dragging) return
  const t = timeAt(e.clientX)
  const s = seg[activeSeg]
  if (dragging === 'start') s.start = Math.min(t, s.end - 0.05)
  else s.end = Math.max(t, s.start + 0.05)
  clampSeg(s)
  syncUI()
  if (el.scrubOn.checked) scrub(dragging === 'start' ? s.start : Math.max(0, s.end - 0.12))
})

const endDrag = () => {
  if (!dragging) return
  el.hStart.classList.remove('grabbed')
  el.hEnd.classList.remove('grabbed')
  dragging = null
}
el.wrap.addEventListener('pointerup', endDrag)
el.wrap.addEventListener('pointercancel', endDrag)

// 숫자 입력
el.numStart.addEventListener('input', () => {
  const s = seg[activeSeg]
  s.start = Number(el.numStart.value)
  clampSeg(s)
  syncUI()
})
el.numEnd.addEventListener('input', () => {
  const s = seg[activeSeg]
  s.end = Number(el.numEnd.value)
  clampSeg(s)
  syncUI()
})
$('#btn-nudge-in').addEventListener('click', () => nudge('start', 0.05))
$('#btn-nudge-out').addEventListener('click', () => nudge('end', -0.05))
function nudge(which, by) {
  const s = seg[activeSeg]
  if (which === 'start') s.start += by
  else s.end += by
  clampSeg(s)
  syncUI()
  if (el.scrubOn.checked) scrub(which === 'start' ? s.start : Math.max(0, s.end - 0.12))
}

// ── 소리: 반복재생 + 스크럽 ────────────────────────────
let loopSrc = null
let loopSeg = null
let loopStartedAt = 0
let rafId = 0

function stopAll() {
  if (loopSrc) {
    try {
      loopSrc.stop()
    } catch {}
    loopSrc = null
  }
  loopSeg = null
  el.loop.classList.remove('on')
  el.loop.textContent = '▶ 반복재생'
  el.playhead.classList.remove('on')
  el.video.pause()
  cancelAnimationFrame(rafId)
}

function playLoop() {
  if (!buffer) return
  void ctx.resume()
  stopAll()
  const s = seg[activeSeg]
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.loop = true
  src.loopStart = s.start
  src.loopEnd = s.end
  src.connect(ctx.destination)
  src.start(0, s.start)
  loopSrc = src
  loopSeg = activeSeg
  loopStartedAt = ctx.currentTime
  el.loop.classList.add('on')
  el.loop.textContent = '■ 정지'
  el.playhead.classList.add('on')

  el.video.currentTime = s.start
  el.video.play().catch(() => {})

  let lastPos = s.start
  const tick = () => {
    if (!loopSrc) return
    const cur = seg[loopSeg]
    const span = Math.max(0.05, cur.end - cur.start)
    const pos = cur.start + ((ctx.currentTime - loopStartedAt) % span)
    el.playhead.style.left = pct(pos)
    if (pos < lastPos) {
      el.video.currentTime = cur.start // 한 바퀴 돌면 영상도 되감기
    }
    lastPos = pos
    rafId = requestAnimationFrame(tick)
  }
  tick()
}

el.loop.addEventListener('click', () => (loopSrc ? stopAll() : playLoop()))

el.playAll.addEventListener('click', () => {
  if (!buffer) return
  void ctx.resume()
  stopAll()
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.connect(ctx.destination)
  src.start(0)
  loopSrc = src
  loopSeg = activeSeg
  loopStartedAt = ctx.currentTime
  src.onended = () => stopAll()
  el.playhead.classList.add('on')
  el.video.currentTime = 0
  el.video.play().catch(() => {})
  const tick = () => {
    if (!loopSrc) return
    el.playhead.style.left = pct(Math.min(duration, ctx.currentTime - loopStartedAt))
    rafId = requestAnimationFrame(tick)
  }
  tick()
})

/** 바를 끌 때 그 지점 소리를 짧게 들려줍니다 */
let lastScrub = 0
function scrub(t) {
  if (!buffer) return
  const now = performance.now()
  if (now - lastScrub < 70) return
  lastScrub = now
  void ctx.resume()
  const src = ctx.createBufferSource()
  const g = ctx.createGain()
  src.buffer = buffer
  const dur = 0.14
  g.gain.setValueAtTime(0.0001, ctx.currentTime)
  g.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur)
  src.connect(g)
  g.connect(ctx.destination)
  src.start(0, Math.max(0, Math.min(t, duration - 0.01)), dur)
}

// 단축키
window.addEventListener('keydown', (e) => {
  if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return
  if (e.code === 'Space') {
    e.preventDefault()
    loopSrc ? stopAll() : playLoop()
  } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    if (!duration) return
    e.preventDefault()
    nudge(activeHandle, (e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.005 : 0.02))
  } else if (e.code === 'Tab') {
    e.preventDefault()
    setSegTab(activeSeg === 'main' ? 'preview' : 'main')
  }
})

// ── 크기 자르기 (영상 / 짤을 따로) ──────────────────────
const CROP_FULL = { x: 0, y: 0, w: 1, h: 1 }
const clamp01 = (v, max = 1) => Math.min(Math.max(v, 0), max)
/** 'full'·'free'·'follow' 는 비율 고정이 없습니다 */
const ratioNum = (mode) =>
  mode === 'full' || mode === 'free' || mode === 'follow' ? null : Number(mode)

const activeCrop = () => crops[cropTarget]
const activeMode = () => cropModes[cropTarget]
/** 짤에 실제로 적용되는 영역 ('영상과 같게'면 영상 크롭을 따릅니다) */
const posterRect = () => (cropModes.poster === 'follow' ? crops.video : crops.poster)
const posterIsFull = () =>
  cropModes.poster === 'follow' ? cropModes.video === 'full' : cropModes.poster === 'full'
/** 그 모드에서 상자를 직접 끌 수 있는지 */
const editable = (mode) => mode !== 'full' && mode !== 'follow'

const place = (box, c) => {
  box.style.left = `${c.x * 100}%`
  box.style.top = `${c.y * 100}%`
  box.style.width = `${c.w * 100}%`
  box.style.height = `${c.h * 100}%`
}

const sizeText = (c) => {
  const pw = Math.round(c.w * vw)
  const ph = Math.round(c.h * vh)
  return `${pw}×${ph} (${(pw / ph).toFixed(2)}:1)`
}

function syncCrop() {
  place(el.cropBox, activeCrop())
  el.cropBox.classList.toggle('on', editable(activeMode()))

  // 편집 중이 아닌 쪽을 점선으로 겹쳐 보여줍니다
  const other = cropTarget === 'video' ? 'poster' : 'video'
  const otherEditable = editable(cropModes[other])
  place(el.cropGhost, other === 'poster' ? posterRect() : crops.video)
  el.cropGhost.classList.toggle('on', otherEditable)

  if (!vw) {
    el.cropInfo.textContent = ''
  } else {
    const v = cropModes.video === 'full' ? `원본 ${vw}×${vh}` : sizeText(crops.video)
    const p =
      cropModes.poster === 'follow'
        ? '영상과 같게'
        : cropModes.poster === 'full'
          ? `원본 ${vw}×${vh}`
          : sizeText(crops.poster)
    el.cropInfo.textContent = `영상 ${v}   ·   짤 ${p}`
  }
  capturePoster()
}

/** 지정한 가로세로비에 맞춰 지금 중심을 유지한 채 상자를 다시 잡습니다 */
function fitRatio(c, R) {
  if (!vw) return
  const cx = c.x + c.w / 2
  const cy = c.y + c.h / 2
  let w = c.w
  let h = (w * vw) / (R * vh)
  if (h > 1) {
    h = 1
    w = (h * R * vh) / vw
  }
  if (w > 1) {
    w = 1
    h = (w * vw) / (R * vh)
  }
  c.w = w
  c.h = h
  c.x = clamp01(cx - w / 2, 1 - w)
  c.y = clamp01(cy - h / 2, 1 - h)
}

function markRatioButtons() {
  const mode = activeMode()
  for (const b of document.querySelectorAll('.btn.ratio')) {
    b.classList.toggle('active', b.dataset.ratio === mode)
  }
  // '영상과 같게'는 짤에만 있는 선택지입니다
  el.ratioFollow.hidden = cropTarget !== 'poster'
}

function setCropTarget(target) {
  cropTarget = target
  for (const t of document.querySelectorAll('.crop-tab')) {
    t.classList.toggle('active', t.dataset.target === target)
  }
  el.stage.classList.toggle('target-poster', target === 'poster')
  document.querySelector('.crop-row').classList.toggle('target-poster', target === 'poster')
  markRatioButtons()
  syncCrop()
}

function setCropMode(mode) {
  cropModes[cropTarget] = mode
  const c = crops[cropTarget]
  if (!editable(mode)) {
    crops[cropTarget] = { ...CROP_FULL }
  } else if (c.w > 0.999 && c.h > 0.999) {
    // 처음 자를 땐 영상 크롭에서 출발하면 손이 덜 갑니다
    const base =
      cropTarget === 'poster' && editable(cropModes.video)
        ? crops.video
        : { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }
    crops[cropTarget] = { ...base }
  }
  const R = ratioNum(mode)
  if (R) fitRatio(crops[cropTarget], R)
  markRatioButtons()
  syncCrop()
}

function restoreCrop(edit) {
  crops = {
    video: edit?.crop ? { ...edit.crop } : { ...CROP_FULL },
    poster: edit?.posterCrop ? { ...edit.posterCrop } : { ...CROP_FULL },
  }
  cropModes = {
    video: edit?.cropMode ?? 'full',
    poster: edit?.posterCropMode ?? 'follow',
  }
  setCropTarget('video')
}

for (const b of document.querySelectorAll('.btn.ratio')) {
  b.addEventListener('click', () => setCropMode(b.dataset.ratio))
}
for (const t of document.querySelectorAll('.crop-tab')) {
  t.addEventListener('click', () => setCropTarget(t.dataset.target))
}

let cropDrag = null
el.stage.addEventListener('pointerdown', (e) => {
  if (!editable(activeMode()) || !vw) return
  const corner = e.target.dataset?.corner
  if (!corner && e.target !== el.cropBox) return
  cropDrag = { mode: corner ?? 'move', x: e.clientX, y: e.clientY, orig: { ...activeCrop() } }
  try {
    el.stage.setPointerCapture(e.pointerId)
  } catch {
    /* 캡처 못 잡아도 드래그는 됩니다 */
  }
  e.preventDefault()
})

el.stage.addEventListener('pointermove', (e) => {
  if (!cropDrag) return
  const r = el.stage.getBoundingClientRect()
  const dx = (e.clientX - cropDrag.x) / r.width
  const dy = (e.clientY - cropDrag.y) / r.height
  const o = cropDrag.orig
  if (cropDrag.mode === 'move') {
    crops[cropTarget] = { w: o.w, h: o.h, x: clamp01(o.x + dx, 1 - o.w), y: clamp01(o.y + dy, 1 - o.h) }
  } else {
    resizeCrop(cropDrag.mode, o, dx, dy)
  }
  syncCrop()
})

const endCropDrag = () => {
  cropDrag = null
}
el.stage.addEventListener('pointerup', endCropDrag)
el.stage.addEventListener('pointercancel', endCropDrag)

/** 끄는 모서리의 반대편을 고정점으로 두고 상자를 다시 만듭니다 (비율 고정 지원) */
function resizeCrop(corner, o, dx, dy) {
  const MIN = 0.06
  const east = corner.includes('e')
  const south = corner.includes('s')
  const ax = east ? o.x : o.x + o.w // 고정되는 반대쪽 모서리
  const ay = south ? o.y : o.y + o.h
  const px = clamp01((east ? o.x + o.w : o.x) + dx)
  const py = clamp01((south ? o.y + o.h : o.y) + dy)
  const maxW = east ? 1 - ax : ax
  const maxH = south ? 1 - ay : ay

  let w = Math.abs(px - ax)
  let h = Math.abs(py - ay)
  const R = ratioNum(activeMode())
  if (R) {
    h = (w * vw) / (R * vh)
    if (h > maxH) {
      h = maxH
      w = (h * R * vh) / vw
    }
    if (w > maxW) {
      w = maxW
      h = (w * vw) / (R * vh)
    }
    if (h < MIN) {
      h = MIN
      w = (h * R * vh) / vw
    }
  }
  w = Math.max(MIN, Math.min(w, maxW))
  h = Math.max(MIN, Math.min(h, maxH))
  crops[cropTarget] = { w, h, x: east ? ax : ax - w, y: south ? ay : ay - h }
}

// ── 짤 ────────────────────────────────────────────────
function capturePoster() {
  const v = el.video
  if (!v.videoWidth) return
  // 짤 크롭 영역만 잘라 담습니다 (영상과 다르게 잡을 수 있습니다)
  const c = posterRect()
  const sx = c.x * v.videoWidth
  const sy = c.y * v.videoHeight
  const sw = Math.max(1, c.w * v.videoWidth)
  const sh = Math.max(1, c.h * v.videoHeight)
  const w = Math.round(Math.min(720, sw))
  const h = Math.max(1, Math.round((w / sw) * sh))
  el.poster.width = w
  el.poster.height = h
  el.poster.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, w, h)
  posterTime = v.currentTime
  el.posterTime.textContent = fmt(posterTime)
}
el.posterBtn.addEventListener('click', capturePoster)

// ── 링크 확인: 제목과 길이를 미리 보여줍니다 ──────────────
/** "90", "1:30", "1:02:30" → 초 */
function parseTime(s) {
  const parts = String(s).trim().split(':')
  if (!parts.length || parts.some((p) => p === '' || !Number.isFinite(Number(p)))) return NaN
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0)
}

let srcDuration = 0
let probedUrl = ''
let probeToken = 0
async function probeUrl() {
  const url = el.url.value.trim()
  if (url && url === probedUrl) return // 같은 링크를 다시 확인하지 않습니다
  probedUrl = url
  srcDuration = 0
  if (!url) {
    el.vidInfo.textContent = ''
    return
  }
  const token = ++probeToken
  el.vidInfo.className = 'vid-info'
  el.vidInfo.textContent = '링크 확인 중…'
  try {
    const res = await fetch(`/api/probe?url=${encodeURIComponent(url)}`)
    const info = await res.json()
    if (token !== probeToken) return
    if (!res.ok) throw new Error(info.error ?? '링크를 읽지 못했습니다')
    srcDuration = info.duration ?? 0
    el.vidInfo.innerHTML = `${info.title ?? ''} · 길이 <b>${fmt(srcDuration)}</b>`
  } catch (e) {
    if (token !== probeToken) return
    probedUrl = '' // 실패한 링크는 다음에 다시 확인합니다
    el.vidInfo.className = 'vid-info err'
    el.vidInfo.textContent = e.message
  }
}
el.url.addEventListener('change', probeUrl)
el.url.addEventListener('paste', () => setTimeout(probeUrl, 0))

/** 받기 전에 시간이 말이 되는지 봅니다. 끝은 비워도 됩니다 (영상 끝까지). */
function checkRange(start, end) {
  const s = parseTime(start)
  if (!Number.isFinite(s)) return '시간은 90 · 1:30 · 1:02:30 형식으로 넣어주세요'
  if (srcDuration && s >= srcDuration) return `영상 길이는 ${fmt(srcDuration)}인데 시작이 그 뒤입니다`
  if (!end) return null // 끝을 비우면 영상 끝까지
  const e = parseTime(end)
  if (!Number.isFinite(e)) return '시간은 90 · 1:30 · 1:02:30 형식으로 넣어주세요'
  if (e <= s) return '끝이 시작보다 뒤여야 합니다'
  if (srcDuration && e > srcDuration) return `영상 길이는 ${fmt(srcDuration)}인데 끝이 그 뒤입니다`
  return null
}

// ── 받기 (SSE) ────────────────────────────────────────
el.grab.addEventListener('click', () => {
  const id = (el.id.value || currentId || nextId()).trim()
  const url = el.url.value.trim()
  const start = el.start.value.trim()
  const end = el.end.value.trim()
  if (!url || !start) {
    el.status.textContent = '링크와 시작 시간을 입력해주세요'
    el.status.className = 'status err'
    return
  }
  const bad = checkRange(start, end)
  if (bad) {
    el.status.textContent = bad
    el.status.className = 'status err'
    return
  }
  el.status.textContent = ''
  el.status.className = 'status'
  el.id.value = id
  currentId = id
  el.grab.disabled = true
  el.grab.textContent = '받는 중…'
  el.log.hidden = false
  el.log.textContent = ''

  const qs = new URLSearchParams({ id, url, start, end })
  const es = new EventSource(`/api/grab?${qs}`)
  const push = (line) => {
    el.log.textContent += `${line}\n`
    el.log.scrollTop = el.log.scrollHeight
  }
  es.addEventListener('log', (e) => push(JSON.parse(e.data)))
  es.addEventListener('fail', (e) => {
    push(`❌ ${JSON.parse(e.data).error}`)
    es.close()
    el.grab.disabled = false
    el.grab.textContent = '영상 받기'
  })
  es.addEventListener('done', async (e) => {
    const d = JSON.parse(e.data)
    push(`✅ 완료 — ${d.duration.toFixed(1)}초 받았습니다`)
    es.close()
    el.grab.disabled = false
    el.grab.textContent = '영상 받기'
    await loadState()
    await loadWork(d.id, { url, grabStart: start, grabEnd: end })
  })
  es.onerror = () => {
    es.close()
    el.grab.disabled = false
    el.grab.textContent = '영상 받기'
  }
})

$('#btn-new').addEventListener('click', () => {
  stopAll()
  currentId = null
  el.id.value = nextId()
  el.name.value = ''
  el.caption.value = ''
  el.url.value = ''
  el.start.value = ''
  el.end.value = ''
  el.useVideo.checked = true
  el.stepTrim.hidden = true
  el.stepSave.hidden = true
  el.status.textContent = ''
  el.vidInfo.textContent = ''
  srcDuration = 0
  probedUrl = ''
  restoreCrop(null)
  el.url.focus()
  loadState()
})

// ── 저장 ──────────────────────────────────────────────
async function save({ onlyPoster }) {
  const id = el.id.value.trim()
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(id)) {
    el.status.textContent = 'id는 영문/숫자/-/_ 만 쓸 수 있습니다'
    el.status.className = 'status err'
    return
  }
  stopAll()
  const btn = onlyPoster ? el.savePoster : el.save
  const label = btn.textContent
  el.save.disabled = true
  el.savePoster.disabled = true
  btn.textContent = onlyPoster ? '짤 만드는 중…' : '자르는 중…'
  el.status.textContent = ''
  el.status.className = 'status'
  try {
    const res = await fetch('/api/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        onlyPoster,
        name: el.name.value.trim(),
        caption: el.caption.value.trim(),
        useVideo: el.useVideo.checked,
        main: seg.main,
        preview: seg.preview,
        posterTime,
        crop: cropModes.video === 'full' ? null : crops.video,
        cropMode: cropModes.video,
        posterCrop: posterIsFull() ? null : { ...posterRect() },
        posterCropMode: cropModes.poster,
        poster: el.poster.width ? el.poster.toDataURL('image/jpeg', 0.9) : null,
      }),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(body.error ?? '저장 실패')
    currentId = id
    await loadState()
    el.status.textContent = onlyPoster
      ? `짤만 다시 저장했습니다 — ${el.poster.width}×${el.poster.height}px`
      : `저장했습니다 — 본편 ${(seg.main.end - seg.main.start).toFixed(2)}초, 미리듣기 ${(seg.preview.end - seg.preview.start).toFixed(2)}초`
    el.status.className = 'status ok'
  } catch (e) {
    el.status.textContent = e.message
    el.status.className = 'status err'
  } finally {
    el.save.disabled = false
    el.savePoster.disabled = false
    btn.textContent = label
  }
}

el.save.addEventListener('click', () => save({ onlyPoster: false }))
el.savePoster.addEventListener('click', () => save({ onlyPoster: true }))

window.addEventListener('resize', () => {
  drawWave()
  syncUI()
})

loadState().then(() => {
  el.id.value = nextId()
})
