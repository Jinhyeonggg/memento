/** 접속·플레이·이탈 기록.
 *
 *  나중에 볼 수 있게 남기는 게 목적이라, 화면에 보여주는 건 없습니다.
 *  기록이 실패해도 게임은 절대 멈추지 않습니다 (전부 조용히 무시).
 *  개인을 식별할 수 있는 값(IP·이름 등)은 보내지도 저장하지도 않습니다. */

const ENDPOINT = import.meta.env.VITE_LOG_URL ?? '/api/log'
const VISITOR_KEY = 'memento:visitor' // 기기 단위 (재방문 판별)
const SESSION_KEY = 'memento:session' // 탭 단위 (새로 열면 새 세션)

const randomId = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

function storedId(store: Storage, key: string): string {
  try {
    let v = store.getItem(key)
    if (!v) {
      v = randomId()
      store.setItem(key, v)
    }
    return v
  } catch {
    return 'anon' // 저장이 막힌 브라우저(시크릿 모드 등)
  }
}

const openedAt = performance.now()
let visitorId = ''
let sessionId = ''
let screen = 'title'
/** 같은 체류에서 이탈 기록이 중복되지 않게. 화면에 돌아오면 다시 열어둡니다 */
let leaveSent = false

export function setScreen(name: string): void {
  screen = name
}

export function track(name: string, data: Record<string, unknown> = {}, beacon = false): void {
  if (!sessionId) return
  try {
    const body = JSON.stringify({
      name,
      screen,
      sessionId,
      visitorId,
      elapsedMs: Math.round(performance.now() - openedAt),
      referrer: document.referrer || '',
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      ...data,
    })
    // 페이지를 떠날 때는 sendBeacon 이라야 끝까지 전송됩니다
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }))
      return
    }
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {})
  } catch {
    /* 기록은 실패해도 그냥 넘어갑니다 */
  }
}

/** 이탈 시점에 함께 남길 값 (지금 몇 짝 맞췄는지 등) */
let leaveInfo: () => Record<string, unknown> = () => ({})

export function setLeaveInfo(fn: () => Record<string, unknown>): void {
  leaveInfo = fn
}

export function initAnalytics(): void {
  visitorId = storedId(localStorage, VISITOR_KEY)
  sessionId = storedId(sessionStorage, SESSION_KEY)
  track('visit')

  const leave = (): void => {
    if (leaveSent) return
    leaveSent = true
    track('leave', leaveInfo(), true)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave()
    else leaveSent = false // 돌아오면 다음 이탈도 기록
  })
  window.addEventListener('pagehide', leave)
}
