#!/usr/bin/env node
// 밈 스튜디오 — 유튜브 링크로 넉넉하게 받아두고(ytvid), 브라우저에서 소리 들으며 구간을 다듬어 저장.
//
//   npm run studio   →   http://localhost:5175
//
// 작업본(넉넉하게 받은 원본)은 .studio/ 에 남고, 저장할 때만 public/assets/memes/ 로 잘라 나갑니다.
// 그래서 구간을 다시 손봐도 재다운로드가 없습니다.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const WORK = join(ROOT, '.studio')
const ASSETS = join(ROOT, 'public', 'assets', 'memes')
const CONTENT = join(ROOT, 'public', 'content')
const UI = join(ROOT, 'scripts', 'studio')
const PORT = Number(process.env.PORT ?? 5175)

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/i
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
}

// ── 외부 명령 ─────────────────────────────────────────────
/** 명령 실행. stdout 전체를 돌려주고, onLine으로 진행 로그를 흘려보냅니다.
 *  onSpawn으로 자식 프로세스를 넘겨받아 중간에 죽일 수 있습니다. */
function run(cmd, args, onLine, onSpawn) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args)
    onSpawn?.(p)
    let stdout = ''
    let tail = ''
    let pending = ''
    const feed = (chunk, isStdout) => {
      const s = chunk.toString()
      if (isStdout) stdout += s
      tail = (tail + s).slice(-4000)
      if (!onLine) return
      // 줄이 청크 경계에서 잘리지 않도록 버퍼링
      pending += s
      const lines = pending.split(/\r?\n|\r/)
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const t = line.trim()
        if (t) onLine(t)
      }
    }
    p.stdout.on('data', (c) => feed(c, true))
    p.stderr.on('data', (c) => feed(c, false))
    p.on('error', reject)
    p.on('close', (code) => {
      if (onLine && pending.trim()) onLine(pending.trim())
      if (code === 0) return resolve(stdout)
      // 인코더 통계 수백 줄 대신 진짜 오류 줄만 골라서 보여줍니다
      const errLines = tail
        .split(/\r?\n|\r/)
        .filter((l) => /^\s*(ERROR|error)[:\s]/.test(l))
        .slice(-2)
        .join('\n')
      reject(new Error(`${cmd} 실패 (code ${code})\n${errLines || tail.slice(-400)}`))
    })
  })
}

/** ytvid가 PATH에 없으면 ~/.local/bin 도 시도 */
async function runYtvid(args, onLine, onSpawn) {
  try {
    await run('ytvid', args, onLine, onSpawn)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    await run(join(homedir(), '.local', 'bin', 'ytvid'), args, onLine, onSpawn)
  }
}

// ── 받는 중인 작업 관리 ───────────────────────────────
// 같은 id로 두 번 받으면 yt-dlp 둘이 같은 .part 파일을 두고 다퉈서
// "No such file or directory: ....mp4.part" 로 깨집니다. 그래서 id당 하나만 돌립니다.
const running = new Map()

async function cancelGrab(id) {
  const job = running.get(id)
  if (!job) return false
  job.cancelled = true
  try {
    job.proc?.kill('SIGTERM')
  } catch {
    /* 이미 끝난 프로세스 */
  }
  await job.done.catch(() => {})
  running.delete(id)
  return true
}

/** 그 id의 작업본과 찌꺼기(.part 등)를 지웁니다. 구간 기록(.json)은 남깁니다. */
async function cleanWork(id) {
  const files = await readdir(WORK).catch(() => [])
  await Promise.all(
    files
      .filter((f) => f.startsWith(`${id}.`) && f !== `${id}.json`)
      .map((f) => unlink(join(WORK, f)).catch(() => {})),
  )
}

async function ffprobeDuration(file) {
  const out = await run('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file,
  ])
  const d = Number.parseFloat(out)
  return Number.isFinite(d) ? d : 0
}

async function ffprobeSize(file) {
  const out = await run('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file,
  ])
  const [w, h] = out.trim().split(',').map(Number)
  return { width: w || 0, height: h || 0 }
}

/** 크롭(0~1 비율) + 720px 축소 필터. crop이 없으면 축소만 합니다. */
function videoFilter(crop, size) {
  const scale = "scale='min(720,iw)':-2"
  if (!crop || !size.width || !size.height) return scale
  const even = (n) => Math.max(2, Math.round(n / 2) * 2)
  const cw = Math.min(even(crop.w * size.width), size.width)
  const ch = Math.min(even(crop.h * size.height), size.height)
  const cx = Math.min(Math.max(0, Math.round(crop.x * size.width)), size.width - cw)
  const cy = Math.min(Math.max(0, Math.round(crop.y * size.height)), size.height - ch)
  return `crop=${cw}:${ch}:${cx}:${cy},${scale}`
}

const exists = (p) =>
  stat(p).then(
    () => true,
    () => false,
  )

// ── 응답 헬퍼 ─────────────────────────────────────────────
const json = (res, code, body) => {
  const s = JSON.stringify(body)
  res.writeHead(code, { 'Content-Type': MIME['.json'], 'Content-Length': Buffer.byteLength(s) })
  res.end(s)
}

async function serveFile(req, res, path) {
  let st
  try {
    st = await stat(path)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end('없는 파일입니다')
  }
  const mime = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const range = req.headers.range
  const m = range && /bytes=(\d*)-(\d*)/.exec(range)
  if (m) {
    const start = m[1] ? Number.parseInt(m[1], 10) : 0
    if (start >= st.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` })
      return res.end()
    }
    const end = Math.min(m[2] ? Number.parseInt(m[2], 10) : st.size - 1, st.size - 1)
    res.writeHead(206, {
      'Content-Type': mime,
      'Content-Range': `bytes ${start}-${end}/${st.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Cache-Control': 'no-store',
    })
    return createReadStream(path, { start, end }).pipe(res)
  }
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': st.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  })
  createReadStream(path).pipe(res)
}

function readBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > limit) {
        reject(new Error('요청이 너무 큽니다'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}'))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

// ── memes.json ───────────────────────────────────────────
const memesPath = join(CONTENT, 'memes.json')
const readMemes = async () => JSON.parse(await readFile(memesPath, 'utf8'))
const writeMemes = (list) => writeFile(memesPath, `${JSON.stringify(list, null, 2)}\n`)

const sidecarPath = (id) => join(WORK, `${id}.json`)
async function readSidecar(id) {
  try {
    return JSON.parse(await readFile(sidecarPath(id), 'utf8'))
  } catch {
    return null
  }
}

// ── 라우팅 ───────────────────────────────────────────────
const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  const path = decodeURIComponent(url.pathname)

  try {
    // 정적 UI
    if (path === '/') return serveFile(req, res, join(UI, 'index.html'))
    if (path === '/studio.css' || path === '/studio.js') return serveFile(req, res, join(UI, path))

    // 작업본 / 최종 에셋
    if (path.startsWith('/work/')) {
      const name = path.slice('/work/'.length)
      if (name.includes('/') || name.includes('..')) return json(res, 400, { error: '잘못된 경로' })
      return serveFile(req, res, join(WORK, name))
    }
    if (path.startsWith('/assets/memes/')) {
      const name = path.slice('/assets/memes/'.length)
      if (name.includes('/') || name.includes('..')) return json(res, 400, { error: '잘못된 경로' })
      return serveFile(req, res, join(ASSETS, name))
    }

    // 현재 상태: memes.json + 작업본 유무 + 저장된 구간
    if (path === '/api/state') {
      const memes = await readMemes()
      const rows = []
      for (const m of memes) {
        rows.push({ ...m, hasWork: await exists(join(WORK, `${m.id}.mp4`)), edit: await readSidecar(m.id) })
      }
      return json(res, 200, { memes: rows })
    }

    // 유튜브 정보 미리보기
    if (path === '/api/probe') {
      const target = url.searchParams.get('url')
      if (!target) return json(res, 400, { error: 'url이 필요합니다' })
      const out = await run('yt-dlp', ['-J', '--no-playlist', '--skip-download', target])
      const info = JSON.parse(out)
      return json(res, 200, {
        title: info.title,
        duration: info.duration,
        uploader: info.uploader,
        thumbnail: info.thumbnail,
      })
    }

    // 넉넉하게 받기 (SSE 진행 로그)
    if (path === '/api/grab') {
      const id = url.searchParams.get('id') ?? ''
      const target = url.searchParams.get('url') ?? ''
      const start = url.searchParams.get('start') ?? ''
      const end = url.searchParams.get('end') ?? ''
      if (!ID_RE.test(id)) return json(res, 400, { error: 'id는 영문/숫자/-/_ 만 가능합니다' })
      if (!target || !start) return json(res, 400, { error: 'url과 시작 시간이 필요합니다' })
      // 끝을 비우면 영상 끝까지 (yt-dlp의 구간 표기 inf)
      const endArg = end.trim() || 'inf'

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)

      const job = { proc: null, cancelled: false, finished: false }
      let settle = () => {}
      job.done = new Promise((r) => {
        settle = r
      })

      // 페이지를 새로고침하거나 탭을 닫으면 받던 것도 멈춥니다 (다음 받기와 안 부딪히게)
      req.on('close', () => {
        if (job.finished) return
        job.cancelled = true
        try {
          job.proc?.kill('SIGTERM')
        } catch {
          /* 이미 끝난 프로세스 */
        }
      })

      try {
        await mkdir(WORK, { recursive: true })
        // 같은 id로 받던 게 있으면 멈추고, 남은 찌꺼기까지 치운 뒤 새로 시작합니다
        if (await cancelGrab(id)) send('log', '받던 작업을 멈추고 다시 시작합니다')
        await cleanWork(id)
        running.set(id, job)

        const out = join(WORK, `${id}.mp4`)
        send('log', `ytvid로 받는 중… (${start} ~ ${end.trim() || '영상 끝까지'})`)
        await runYtvid(
          [target, start, endArg, out],
          (l) => send('log', l),
          (p) => {
            job.proc = p
          },
        )
        if (job.cancelled) throw new Error('받기를 멈췄습니다')
        if (!(await exists(out))) throw new Error('받은 파일이 없습니다. 시작/끝 시간을 확인해주세요')

        const duration = await ffprobeDuration(out)
        if (!duration) throw new Error('받은 영상을 읽을 수 없습니다. 구간을 바꿔 다시 받아주세요')
        await writeFile(
          sidecarPath(id),
          `${JSON.stringify({ url: target, grabStart: start, grabEnd: end, duration }, null, 2)}\n`,
        )
        send('done', { id, duration })
      } catch (e) {
        if (job.cancelled) {
          await cleanWork(id).catch(() => {})
          send('fail', { error: '받기를 멈췄습니다 (다시 받기를 눌렀거나 창을 닫았습니다)' })
        } else {
          await cleanWork(id).catch(() => {})
          send('fail', {
            error: `${String(e.message ?? e)}\n시작/끝 시간이 영상 길이 안에 있는지 확인해주세요.`,
          })
        }
      } finally {
        job.finished = true
        if (running.get(id) === job) running.delete(id)
        settle()
      }
      return res.end()
    }

    // 구간 확정 → 잘라서 저장 + memes.json 등록
    if (path === '/api/render' && req.method === 'POST') {
      const b = await readBody(req)
      const {
        id, name, caption, useVideo, main, preview, poster, posterTime,
        crop, cropMode, posterCrop, posterCropMode, onlyPoster,
      } = b
      if (!ID_RE.test(id ?? '')) return json(res, 400, { error: 'id는 영문/숫자/-/_ 만 가능합니다' })
      const src = join(WORK, `${id}.mp4`)
      if (!(await exists(src))) return json(res, 400, { error: '작업본이 없습니다. 먼저 영상을 받아주세요' })

      const list = await readMemes()
      const i = list.findIndex((m) => m.id === id)
      if (onlyPoster && i < 0) {
        return json(res, 400, { error: '아직 등록되지 않은 밈입니다. 먼저 "잘라서 저장"을 해주세요' })
      }

      const mainDur = Math.max(0.1, main.end - main.start)
      const prevDur = Math.max(0.1, preview.end - preview.start)
      const size = await ffprobeSize(src)
      const vf = videoFilter(crop, size)
      // 짤은 영상과 다른 영역으로 자를 수 있습니다 (posterCrop 이 없으면 영상 크롭을 따릅니다)
      const posterVf = videoFilter(posterCrop ?? crop, size)
      await mkdir(ASSETS, { recursive: true })

      if (!onlyPoster) {
        // 전체 오디오 (매칭 후)
        await run('ffmpeg', [
          '-y', '-i', src, '-ss', String(main.start), '-t', String(mainDur),
          '-vn', '-c:a', 'libmp3lame', '-q:a', '4', join(ASSETS, `${id}.full.mp3`),
        ])
        // 짧은 오디오 (매칭 전)
        await run('ffmpeg', [
          '-y', '-i', src, '-ss', String(preview.start), '-t', String(prevDur),
          '-vn', '-c:a', 'libmp3lame', '-q:a', '4', join(ASSETS, `${id}.short.mp3`),
        ])
        // 영상 (매칭 연출) — 웹 재생용으로 720p h264 + faststart
        if (useVideo) {
          await run('ffmpeg', [
            '-y', '-i', src, '-ss', String(main.start), '-t', String(mainDur),
            '-vf', vf,
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
            '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
            join(ASSETS, `${id}.mp4`),
          ])
        }
      }

      // 짤 — 브라우저에서 고른 프레임, 없으면 ffmpeg로 뽑기
      const jpg = join(ASSETS, `${id}.jpg`)
      if (typeof poster === 'string' && poster.startsWith('data:image/')) {
        await writeFile(jpg, Buffer.from(poster.slice(poster.indexOf(',') + 1), 'base64'))
      } else {
        await run('ffmpeg', [
          '-y', '-i', src, '-ss', String(posterTime ?? main.start + 0.3),
          '-frames:v', '1', '-vf', posterVf, jpg,
        ])
      }

      // memes.json 갱신 (짤만 저장할 땐 기존 항목의 소리·영상 경로를 그대로 둡니다)
      const entry = onlyPoster
        ? { ...list[i], name: name || id, caption: caption ?? '' }
        : {
            id,
            name: name || id,
            caption: caption ?? '',
            image: `assets/memes/${id}.jpg`,
            audioShort: `assets/memes/${id}.short.mp3`,
            audioFull: `assets/memes/${id}.full.mp3`,
            ...(useVideo ? { video: `assets/memes/${id}.mp4` } : {}),
          }
      if (i >= 0) list[i] = entry
      else list.push(entry)
      await writeMemes(list)

      // 다시 편집할 때 바가 그대로 복원되도록 구간 기록
      const side = (await readSidecar(id)) ?? {}
      await writeFile(
        sidecarPath(id),
        `${JSON.stringify(
          { ...side, main, preview, posterTime, crop, cropMode, posterCrop, posterCropMode, name, caption, useVideo },
          null,
          2,
        )}\n`,
      )
      return json(res, 200, { ok: true, entry })
    }

    // 목록에서 빼기 (파일은 남깁니다)
    if (path === '/api/remove' && req.method === 'POST') {
      const { id } = await readBody(req)
      const list = await readMemes()
      await writeMemes(list.filter((m) => m.id !== id))
      return json(res, 200, { ok: true })
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('없는 주소입니다')
  } catch (e) {
    console.error(e)
    if (!res.headersSent) json(res, 500, { error: String(e.message ?? e) })
    else res.end()
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`밈 스튜디오 → http://localhost:${PORT}`)
})
