import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Plugin, defineConfig } from 'vite'

/** 개발용 랭킹 API. 기록은 .studio/ranking.json 에 쌓입니다.
 *  배포할 때는 같은 모양의 /api/ranking 을 서버에 두거나,
 *  .env 의 VITE_RANKING_URL 로 다른 주소를 가리키면 됩니다. */
const STORE = join(process.cwd(), '.studio', 'ranking.json')
const NAME_MAX = 8
const MIN_SECONDS = 3
const MAX_SECONDS = 3600

interface Row {
  name: string
  seconds: number
  at: number
}

const read = (): Row[] => {
  try {
    const rows = JSON.parse(readFileSync(STORE, 'utf8'))
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

const write = (rows: Row[]): void => {
  mkdirSync(join(process.cwd(), '.studio'), { recursive: true })
  writeFileSync(STORE, `${JSON.stringify(rows, null, 2)}\n`)
}

const sortRows = (rows: Row[]): Row[] =>
  [...rows].sort((a, b) => a.seconds - b.seconds || a.at - b.at)

function board(rows: Row[], seconds: number, limit: number) {
  const sorted = sortRows(rows)
  return {
    entries: sorted.slice(0, limit),
    total: sorted.length,
    rank: sorted.filter((r) => r.seconds < seconds).length + 1,
  }
}

function rankingApi(): Plugin {
  return {
    name: 'ranking-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/ranking', (req, res) => {
        const send = (code: number, body: unknown): void => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }
        const url = new URL(req.url ?? '/', 'http://localhost')

        if (req.method === 'GET') {
          const seconds = Number(url.searchParams.get('seconds') ?? 0)
          const limit = Math.min(Number(url.searchParams.get('limit') ?? 10), 100)
          return send(200, board(read(), seconds, limit))
        }

        if (req.method === 'POST') {
          let body = ''
          req.on('data', (c) => {
            body += c
            if (body.length > 4096) req.destroy()
          })
          req.on('end', () => {
            try {
              const { name, seconds } = JSON.parse(body || '{}')
              const clean = String(name ?? '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, NAME_MAX)
              const secs = Number(seconds)
              if (!clean) return send(400, { error: '닉네임이 필요합니다' })
              if (!Number.isFinite(secs) || secs < MIN_SECONDS || secs > MAX_SECONDS) {
                return send(400, { error: '기록이 올바르지 않습니다' })
              }
              const at = Date.now()
              const rows = read()
              rows.push({ name: clean, seconds: secs, at })
              write(rows)
              send(200, { ...board(rows, secs, 10), at })
            } catch {
              send(400, { error: '잘못된 요청입니다' })
            }
          })
          return
        }

        send(405, { error: '지원하지 않는 요청입니다' })
      })
    },
  }
}

/** index.html 의 %SITE_URL% 을 실제 주소로 바꿉니다.
 *  카톡·인스타 미리보기(og:image)는 상대 경로를 못 읽어서 절대 주소가 꼭 필요합니다.
 *  우선순위: SITE_URL 환경변수 → Vercel 운영 도메인 → 로컬 주소 */
function siteUrl(): Plugin {
  const url = (
    process.env.SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '') ||
    'http://localhost:5173'
  ).replace(/\/+$/, '')
  return {
    name: 'site-url',
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', url),
  }
}

/** 개발용 기록 API. 배포에서는 api/log.js 가 Supabase에 넣습니다.
 *  여기서는 .studio/events.jsonl 에 한 줄씩 쌓습니다. */
function logApi(): Plugin {
  const FILE = join(process.cwd(), '.studio', 'events.jsonl')
  return {
    name: 'log-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/log', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          return res.end()
        }
        let body = ''
        req.on('data', (c) => {
          body += c
          if (body.length > 8192) req.destroy()
        })
        req.on('end', () => {
          try {
            const row = { at: new Date().toISOString(), ...JSON.parse(body || '{}') }
            mkdirSync(join(process.cwd(), '.studio'), { recursive: true })
            appendFileSync(FILE, `${JSON.stringify(row)}\n`)
          } catch {
            /* 기록 실패는 무시 */
          }
          res.statusCode = 204
          res.end()
        })
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [rankingApi(), logApi(), siteUrl()],
  server: { port: 5173 },
})
