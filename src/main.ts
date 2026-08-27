import './styles.css'
import { initAnalytics, setLeaveInfo, setScreen, track } from './analytics'
import { AudioEngine } from './audio'
import { buildDeck, formatTime, Stopwatch } from './game'
import {
  type Board,
  cleanName,
  fetchBoard,
  register,
  rememberedName,
  rememberName,
} from './ranking'
import type { Card, GameConfig, MemeDef, Strings } from './types'

const BEST_KEY = 'memento:best'
const DEBUG = new URLSearchParams(location.search).has('debug')

const isVideoFile = (src: string): boolean => /\.(mp4|webm|mov)$/i.test(src)

const $ = <T extends HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel)
  if (!el) throw new Error(`missing element: ${sel}`)
  return el
}

async function loadJson<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`로드 실패: ${path}`)
  return res.json() as Promise<T>
}

function applyStrings(strings: Strings): void {
  document.querySelectorAll<HTMLElement>('[data-str]').forEach((el) => {
    const key = el.dataset.str as keyof Strings
    const val = strings[key]
    if (typeof val === 'string') el.textContent = val
  })
  document.title = `${strings.title} — ${strings.ribbon}`
}

function showScreen(id: string): void {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'))
  $(`#${id}`).classList.add('active')
  setScreen(id.replace('screen-', ''))
}

async function boot(): Promise<void> {
  initAnalytics()
  const [strings, config, memes] = await Promise.all([
    loadJson<Strings>('content/strings.json'),
    loadJson<GameConfig>('content/config.json'),
    loadJson<MemeDef[]>('content/memes.json'),
  ])
  applyStrings(strings)

  const memeById = new Map(memes.map((m) => [m.id, m]))
  const aspect = new Map<string, number>()
  const audio = new AudioEngine()
  const watch = new Stopwatch()
  if (DEBUG) Object.assign(window, { __audio: audio })

  // 매칭 연출용 영상은 이번 판에 나오는 밈 것만 미리 버퍼링한다 (풀이 커도 로딩이 늘지 않게)
  const videoCache = new Map<string, HTMLVideoElement>()
  function preloadVideos(cards: Card[]): void {
    for (const id of new Set(cards.map((c) => c.memeId))) {
      if (videoCache.has(id)) continue
      const m = memeById.get(id)
      if (!m?.video || !isVideoFile(m.video)) continue
      const v = document.createElement('video')
      v.src = m.video
      v.preload = 'auto'
      v.playsInline = true
      videoCache.set(id, v)
    }
  }

  const grid = $('#grid')
  const hudTime = $('#hud-time')
  const celebration = $('#celebration')
  const celeCaption = $('#cele-caption')
  const celeMedia = $('#cele-media')

  // ── 타이틀 ──
  const startBtn = $<HTMLButtonElement>('#btn-start')
  const startLabel = $('#start-label')
  const best = Number(localStorage.getItem(BEST_KEY) ?? 0)
  if (best > 0) {
    $('#title-best').hidden = false
    $('#title-best-time').textContent = `${formatTime(best)}초`
  }

  try {
    await Promise.all([
      audio.loadMemes(memes),
      ...memes.map(
        (m) =>
          new Promise<void>((resolve) => {
            const img = new Image()
            img.onload = () => {
              // 짤 비율을 기억해 뒀다가 연출 칸 모양을 맞춥니다
              if (img.naturalHeight) aspect.set(m.id, img.naturalWidth / img.naturalHeight)
              resolve()
            }
            img.onerror = () => resolve()
            img.src = m.image
          }),
      ),
    ])
    startLabel.textContent = strings.start
    startBtn.disabled = false
  } catch (e) {
    startLabel.textContent = '로드 실패 — 새로고침 해주세요'
    console.error(e)
    return
  }

  // ── 소리 확인 → 게임 시작 ──
  const soundCheck = $('#sound-check')
  const soundAsk = $('#sound-ask')
  const soundFix = $('#sound-fix')
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent)

  function playTestSound(): void {
    audio.stopBgm() // 테스트 소리를 또렷하게 듣도록
    setTimeout(() => audio.sfx('test'), 320)
  }

  function beginGame(): void {
    audio.stopBgm()
    soundCheck.hidden = true
    track('start')
    newGame()
    showScreen('screen-game')
  }

  startBtn.addEventListener('click', () => {
    audio.unlock()
    audio.sfx('start')
    soundAsk.hidden = false
    soundFix.hidden = true
    soundCheck.hidden = false
    playTestSound()
  })

  $('#btn-sound-yes').addEventListener('click', () => {
    track('sound_ok')
    beginGame()
  })

  $('#btn-sound-no').addEventListener('click', () => {
    track('sound_fail')
    const steps = isIOS ? strings.fixIos : strings.fixAndroid
    const list = $('#fix-list')
    list.innerHTML = ''
    for (const step of steps) {
      const li = document.createElement('li')
      li.textContent = step
      list.appendChild(li)
    }
    soundAsk.hidden = true
    soundFix.hidden = false
  })

  $('#btn-retest').addEventListener('click', () => {
    soundFix.hidden = true
    soundAsk.hidden = false
    playTestSound()
  })

  $('#btn-skip-test').addEventListener('click', beginGame)

  // 타이틀에서 화면을 처음 만질 때 배경음악을 켭니다.
  // 브라우저 정책상 그 전에는 어떤 소리도 낼 수 없습니다.
  const bgmOnFirstTouch = (e: Event): void => {
    if (!$('#screen-title').classList.contains('active')) return
    if (e.target instanceof Element && e.target.closest('#btn-start')) return
    document.removeEventListener('pointerdown', bgmOnFirstTouch)
    audio.unlock()
    audio.startBgm()
  }
  document.addEventListener('pointerdown', bgmOnFirstTouch)

  // 도중에 나갔을 때 어디까지 했는지 같이 남깁니다
  setLeaveInfo(() => ({
    matched: matchedCount,
    pairs: deck.length / 2,
    playMs: watch.started ? Math.round(watch.elapsed() * 1000) : 0,
  }))

  // ── 게임 상태 ──
  let deck: Card[] = []
  let cardEls: HTMLButtonElement[] = []
  let firstPick = -1
  let locked = false
  let matchedCount = 0
  let finalTime = 0

  function newGame(): void {
    audio.stop()
    deck = buildDeck(memes, config.pairs)
    preloadVideos(deck)
    firstPick = -1
    locked = false
    matchedCount = 0
    watch.reset()
    hudTime.textContent = '0.0'
    renderGrid()
  }

  function renderGrid(): void {
    grid.innerHTML = ''
    cardEls = deck.map((card, idx) => {
      const btn = document.createElement('button')
      btn.className = 'card'
      btn.type = 'button'
      if (DEBUG) {
        btn.dataset.meme = card.memeId
        btn.dataset.kind = card.kind
      }
      const meme = memeById.get(card.memeId)
      const faceUp =
        card.kind === 'img'
          ? `<img src="${meme?.image ?? ''}" alt="${meme?.name ?? ''}" draggable="false">`
          : `<span class="snd-icon">🔊</span><span class="bars"><b></b><b></b><b></b><b></b><b></b></span>`
      // 짤 카드는 남는 여백을 같은 짤을 흐리게 깔아 메웁니다
      const faceStyle =
        card.kind === 'img' && meme ? ` style="--zzal:url('${meme.image}')"` : ''
      btn.innerHTML = `
        <span class="card-inner">
          <span class="face face-down">?</span>
          <span class="face face-up face-${card.kind}"${faceStyle}>${faceUp}</span>
        </span>`
      btn.addEventListener('click', () => onFlip(idx))
      grid.appendChild(btn)
      return btn
    })
  }

  function onFlip(idx: number): void {
    const el = cardEls[idx]
    if (locked || el.classList.contains('open') || el.classList.contains('matched')) return
    if (!watch.started) watch.start()

    // 틀려도 소리는 끝까지 들려주고, 다음 쌍을 시도할 때 끊습니다
    if (firstPick < 0) audio.stop()

    const card = deck[idx]
    el.classList.add('open')
    // 짤 카드는 가볍고 짧게, 소리 카드는 넘김 소리
    audio.sfx(card.kind === 'img' ? 'tap' : 'flip')

    if (card.kind === 'snd') {
      // 매칭 전: 짧은 클립 재생
      audio.play(`${card.memeId}:short`)
    }

    if (firstPick < 0) {
      firstPick = idx
      return
    }

    const a = firstPick
    const b = idx
    firstPick = -1
    locked = true

    if (deck[a].memeId === deck[b].memeId) {
      matchedCount++
      // 화면 표시·랭킹 등록·비교가 모두 같은 값을 쓰도록 0.1초 단위로 맞춥니다
      if (matchedCount === deck.length / 2) finalTime = Math.round(watch.elapsed() * 10) / 10
      // 탭 제스처 안에서 바로 호출해야 소리 있는 영상 재생이 허용됨 (iOS)
      celebrate(deck[a].memeId, [a, b])
    } else {
      setTimeout(() => {
        audio.sfx('fail')
        cardEls[a].classList.add('shake')
        cardEls[b].classList.add('shake')
      }, 300)
      setTimeout(() => {
        for (const i of [a, b]) cardEls[i].classList.remove('open', 'shake')
        locked = false
      }, config.mismatchFlipbackMs)
    }
  }

  // ── 매칭 연출 ──
  // 소리는 즉시 시작(제스처 컨텍스트 유지), 오버레이는 카드 넘김이 보이도록 0.5초 뒤 표시.
  // 영상(mp4/webm/mov)이면 영상 자체 소리로, 아니면 이미지/움짤 + 전체(없으면 짧은) 오디오.
  function celebrate(memeId: string, pair: [number, number]): void {
    const meme = memeById.get(memeId)
    if (!meme) return
    watch.pause()
    audio.stop()

    celeCaption.textContent = meme.caption
    celeMedia.innerHTML = ''
    // 짤 비율대로 칸 모양을 맞추고(너무 납작·길쭉하지 않게 제한), 여백은 흐린 배경으로 메웁니다
    const ar = Math.min(Math.max(aspect.get(memeId) ?? 1, 0.72), 1.8)
    celeMedia.style.setProperty('--ar', String(ar))
    celeMedia.style.setProperty('--zzal', `url('${meme.image}')`)

    const showAt = performance.now() + 500
    let closed = false
    let mediaDone = false
    let video: HTMLVideoElement | null = null

    const close = (): void => {
      if (closed) return
      closed = true
      audio.stop()
      if (video) {
        video.pause()
        video.onended = null
        video.onerror = null
      }
      celebration.hidden = true
      celebration.classList.remove('pending')
      celebration.onclick = null
      celeMedia.innerHTML = ''
      for (const i of pair) {
        cardEls[i].classList.remove('open')
        cardEls[i].classList.add('matched')
      }
      watch.resume()
      locked = false
      if (matchedCount === deck.length / 2) finish()
    }

    const scheduleClose = (): void => {
      if (closed) return
      mediaDone = true
      const wait = Math.max(0, showAt + config.celebrationMinMs - performance.now())
      window.setTimeout(close, wait)
    }

    // 영상은 화면에 붙어 있어야 재생이 허용되므로 먼저 띄우고 투명하게 둡니다
    celebration.hidden = false
    celebration.classList.add('pending')

    if (meme.video && isVideoFile(meme.video)) {
      video = videoCache.get(memeId) ?? null
      if (video) {
        video.currentTime = 0
        video.muted = false
        video.loop = false
        video.onended = scheduleClose
        video.onerror = scheduleClose
        celeMedia.appendChild(video)
        video.play().catch(scheduleClose)
      } else {
        scheduleClose()
      }
    } else {
      const img = document.createElement('img')
      img.src = meme.video ?? meme.image // gif/svg 움짤 또는 고정 이미지
      img.alt = meme.name
      img.draggable = false
      celeMedia.appendChild(img)
      const key = audio.has(`${memeId}:full`) ? `${memeId}:full` : `${memeId}:short`
      audio.play(key, scheduleClose)
    }

    window.setTimeout(() => {
      if (closed) return
      celebration.classList.remove('pending') // 여기서 실제로 보이기 시작
      celebration.onclick = close // 탭해서 스킵
    }, 500)
    // 미디어가 끝나지 않아도 연출이 영원히 안 닫히는 일이 없도록 백스톱
    window.setTimeout(() => {
      if (!mediaDone) close()
    }, 20000)
  }

  // ── 결과 + 랭킹 ──
  const rankLine = $('#rank-line')
  const registerBox = $('#register-box')
  const boardEl = $('#board')
  const boardList = $('#board-list')
  const boardNote = $('#board-note')
  const nickname = $<HTMLInputElement>('#nickname')
  const registerBtn = $<HTMLButtonElement>('#btn-register')
  /** 방금 등록한 줄을 표시하려고 기억해 둡니다 */
  let myEntryAt = 0

  function finish(): void {
    watch.reset()
    audio.sfx('clear')
    $('#result-time').textContent = formatTime(finalTime)

    const prevBest = Number(localStorage.getItem(BEST_KEY) ?? 0)
    const isNewBest = prevBest === 0 || finalTime < prevBest
    if (isNewBest) localStorage.setItem(BEST_KEY, String(finalTime))
    $('#new-best').hidden = !isNewBest
    const bestNow = isNewBest ? finalTime : prevBest
    $('#result-best').hidden = false
    $('#result-best-time').textContent = `${formatTime(bestNow)}초`

    // 등록 전 상태로 되돌리고 등수를 물어봅니다
    rankLine.hidden = true
    boardEl.hidden = true
    registerBox.hidden = true
    myEntryAt = 0
    nickname.value = rememberedName()
    nickname.placeholder = strings.nicknamePlaceholder
    registerBtn.disabled = false
    registerBtn.textContent = strings.register

    showScreen('screen-result')
    track('clear', { seconds: finalTime, playMs: Math.round(finalTime * 1000), pairs: deck.length / 2 })
    void showRankPreview()
  }

  async function showRankPreview(): Promise<void> {
    const board = await fetchBoard(finalTime)
    rankLine.innerHTML =
      board.rank === 1
        ? strings.rankFirst
        : strings.rankPreview.replace('{rank}', `<b>${board.rank}</b>`)
    rankLine.hidden = false
    registerBox.hidden = false
    renderBoard(board)
    boardEl.hidden = board.entries.length === 0
  }

  function renderBoard(board: Board): void {
    $('#board-total').textContent = strings.boardTotal.replace('{total}', String(board.total))
    boardList.innerHTML = ''
    if (board.entries.length === 0) {
      const li = document.createElement('li')
      li.className = 'board-empty'
      li.textContent = strings.boardEmpty
      boardList.appendChild(li)
    }
    board.entries.forEach((entry, i) => {
      const li = document.createElement('li')
      if (myEntryAt && entry.at === myEntryAt) li.className = 'me'
      const no = document.createElement('span')
      no.className = 'no'
      no.textContent = `${i + 1}`
      const nm = document.createElement('span')
      nm.className = 'nm'
      nm.textContent = entry.name // 이름은 그대로 넣지 않고 텍스트로만 (HTML 주입 방지)
      const sec = document.createElement('span')
      sec.className = 'sec'
      sec.textContent = `${formatTime(entry.seconds)}초`
      li.append(no, nm, sec)
      boardList.appendChild(li)
    })
    // 내가 상위 목록 밖이면 맨 아래에 내 줄을 따로 붙입니다
    if (myEntryAt && board.rank > board.entries.length) {
      const gap = document.createElement('li')
      gap.className = 'gap'
      gap.textContent = strings.boardMore
      const li = document.createElement('li')
      li.className = 'me'
      const no = document.createElement('span')
      no.className = 'no'
      no.textContent = `${board.rank}`
      const nm = document.createElement('span')
      nm.className = 'nm'
      nm.textContent = cleanName(nickname.value)
      const sec = document.createElement('span')
      sec.className = 'sec'
      sec.textContent = `${formatTime(finalTime)}초`
      li.append(no, nm, sec)
      boardList.append(gap, li)
    }
    boardNote.textContent = board.local ? strings.localOnly : ''
  }

  registerBtn.addEventListener('click', async () => {
    const name = cleanName(nickname.value)
    if (!name) {
      toast(strings.needNickname)
      nickname.focus()
      return
    }
    registerBtn.disabled = true
    registerBtn.textContent = strings.registering
    rememberName(name)
    const board = await register(name, finalTime)
    // 서버가 알려준 등록 시각으로 내 줄을 찾습니다 (없으면 이름·기록으로)
    myEntryAt =
      board.at ??
      board.entries.find((e) => e.name === name && e.seconds === finalTime)?.at ??
      0
    renderBoard(board)
    boardEl.hidden = false
    registerBox.hidden = true
    rankLine.innerHTML = strings.registered.replace('{rank}', `<b>${board.rank}</b>`)
    track('register', { seconds: finalTime })
  })

  nickname.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') registerBtn.click()
  })

  $('#btn-register-later').addEventListener('click', () => {
    registerBox.hidden = true
  })

  $('#btn-retry').addEventListener('click', () => {
    track('retry')
    newGame()
    showScreen('screen-game')
  })

  $('#btn-share').addEventListener('click', async () => {
    const text = strings.shareText
      .replace('{title}', strings.title)
      .replace('{time}', formatTime(finalTime))
    const url = location.origin + location.pathname
    try {
      if (navigator.share) {
        await navigator.share({ text, url })
      } else {
        await navigator.clipboard.writeText(`${text} ${url}`)
        toast(strings.shareCopied)
      }
    } catch {
      /* 사용자가 공유 취소 */
    }
  })

  let toastTimer = 0
  function toast(msg: string): void {
    const el = $('#toast')
    el.textContent = msg
    el.hidden = false
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => {
      el.hidden = true
    }, 2200)
  }

  // ── HUD 타이머 ──
  function tick(): void {
    if (watch.started) hudTime.textContent = formatTime(watch.elapsed())
    requestAnimationFrame(tick)
  }
  tick()
}

void boot()
