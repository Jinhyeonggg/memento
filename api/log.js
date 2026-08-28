// 접속·플레이·이탈 기록 API (Vercel 서버리스 함수) → Supabase events 테이블
//
// 환경변수는 랭킹과 같은 것을 씁니다.
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
//
// IP나 원본 User-Agent 문자열은 저장하지 않습니다. 기기·브라우저 종류로만 분류해 남깁니다.

const TABLE = 'events'
const MAX_TEXT = 200
const ALLOWED = new Set([
  'visit', 'start', 'clear', 'register', 'retry', 'leave', 'sound_ok', 'sound_fail',
])

const clip = (v, n = MAX_TEXT) => (typeof v === 'string' ? v.slice(0, n) : null)
const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null)

/** User-Agent 를 종류로만 분류합니다 (원문은 버립니다) */
function classify(ua = '') {
  const u = ua.toLowerCase()
  const browser = /instagram/.test(u)
    ? 'instagram-inapp'
    : /kakaotalk/.test(u)
      ? 'kakao-inapp'
      : /fban|fbav|fb_iab/.test(u)
        ? 'facebook-inapp'
        : /naver/.test(u)
          ? 'naver-inapp'
          : /line\//.test(u)
            ? 'line-inapp'
            : /samsungbrowser/.test(u)
              ? 'samsung'
              : /edg\//.test(u)
                ? 'edge'
                : /firefox|fxios/.test(u)
                  ? 'firefox'
                  : /chrome|crios/.test(u)
                    ? 'chrome'
                    : /safari/.test(u)
                      ? 'safari'
                      : 'other'
  const device = /ipad|tablet/.test(u)
    ? 'tablet'
    : /mobile|iphone|android/.test(u)
      ? 'mobile'
      : 'desktop'
  const os = /iphone|ipad|ipod/.test(u)
    ? 'ios'
    : /android/.test(u)
      ? 'android'
      : /mac os/.test(u)
        ? 'mac'
        : /windows/.test(u)
          ? 'windows'
          : 'other'
  return { browser, device, os }
}

/** 어디서 들어왔는지 (인앱 브라우저면 그 앱 이름이 우선) */
function sourceOf(referrer, browser) {
  if (browser.endsWith('-inapp')) return browser.replace('-inapp', '')
  if (!referrer) return 'direct'
  try {
    return new URL(referrer).hostname.replace(/^www\./, '').slice(0, 60)
  } catch {
    return 'other'
  }
}

export default async function handler(req, res) {
  // 기록은 실패해도 조용히 넘어갑니다. 절대 게임 쪽에 영향을 주지 않습니다.
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).end()
  }
  try {
    const url = process.env.SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) return res.status(204).end() // 설정 전이면 그냥 버립니다

    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
    const name = clip(b.name, 20)
    if (!name || !ALLOWED.has(name)) return res.status(204).end()

    const { browser, device, os } = classify(req.headers['user-agent'] ?? '')
    const row = {
      session_id: clip(b.sessionId, 40) ?? 'anon',
      visitor_id: clip(b.visitorId, 40) ?? 'anon',
      name,
      screen: clip(b.screen, 20),
      elapsed_ms: int(b.elapsedMs),
      play_ms: int(b.playMs),
      seconds: Number.isFinite(Number(b.seconds)) ? Number(b.seconds) : null,
      matched: int(b.matched),
      pairs: int(b.pairs),
      referrer: clip(b.referrer),
      source: sourceOf(b.referrer, browser),
      browser,
      device,
      os,
      viewport: clip(b.viewport, 20),
    }

    const saved = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/${TABLE}`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(row),
    })
    // fetch 는 404·400 에도 예외를 던지지 않습니다. 확인하지 않으면
    // 테이블이 없거나 컬럼이 어긋나도 기록이 조용히 사라집니다.
    if (!saved.ok) {
      const why = await saved.text().catch(() => '')
      console.error('log: supabase 저장 실패', saved.status, why.slice(0, 300))
    }
    return res.status(204).end()
  } catch (e) {
    console.error('log', e)
    return res.status(204).end()
  }
}
