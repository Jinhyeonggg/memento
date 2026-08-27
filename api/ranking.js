// 랭킹보드 API (Vercel 서버리스 함수) — 기록은 Supabase에 쌓입니다.
//
// Vercel 프로젝트 설정 → Environment Variables 에 아래 두 개가 필요합니다.
//   SUPABASE_URL               https://xxxxxxxx.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY  service_role 키 (서버에서만 씁니다. 절대 공개 금지)
//
// 테이블 만드는 SQL은 README의 "배포" 항목에 있습니다.

const TABLE = 'rankings'
const NAME_MAX = 8
const MIN_SECONDS = 3
const MAX_SECONDS = 3600
const LIMIT_MAX = 100

const round1 = (n) => Math.round(n * 10) / 10

function credentials() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 환경변수가 없습니다')
  }
  return { url: url.replace(/\/+$/, ''), key }
}

async function supabase(path, init = {}) {
  const { url, key } = credentials()
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  })
  if (!res.ok) throw new Error(`supabase ${res.status}: ${await res.text()}`)
  return res
}

/** Prefer: count=exact 로 개수만 받아옵니다 (Content-Range: 0-0/42) */
async function countRows(filter = '') {
  const res = await supabase(`${TABLE}?select=id&limit=1${filter}`, {
    headers: { Prefer: 'count=exact' },
  })
  const range = res.headers.get('content-range') ?? '*/0'
  return Number(range.split('/')[1]) || 0
}

async function board(seconds, limit) {
  const [entries, total, faster] = await Promise.all([
    supabase(`${TABLE}?select=name,seconds,at&order=seconds.asc,at.asc&limit=${limit}`).then((r) =>
      r.json(),
    ),
    countRows(),
    Number.isFinite(seconds) ? countRows(`&seconds=lt.${seconds}`) : Promise.resolve(0),
  ])
  return { entries, total, rank: faster + 1 }
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const seconds = round1(Number(req.query?.seconds))
      const limit = Math.min(Math.max(Number(req.query?.limit) || 10, 1), LIMIT_MAX)
      return res.status(200).json(await board(seconds, limit))
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
      const name = String(body.name ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, NAME_MAX)
      const seconds = round1(Number(body.seconds))
      if (!name) return res.status(400).json({ error: '닉네임이 필요합니다' })
      if (!Number.isFinite(seconds) || seconds < MIN_SECONDS || seconds > MAX_SECONDS) {
        return res.status(400).json({ error: '기록이 올바르지 않습니다' })
      }
      const at = Date.now()
      await supabase(TABLE, { method: 'POST', body: JSON.stringify({ name, seconds, at }) })
      return res.status(200).json({ ...(await board(seconds, 10)), at })
    }

    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: '지원하지 않는 요청입니다' })
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: '랭킹 서버에 문제가 있습니다' })
  }
}
