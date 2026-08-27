/** 랭킹보드.
 *  서버(API)가 있으면 거기에, 없으면 이 기기(localStorage)에 기록합니다.
 *  API 주소는 .env 의 VITE_RANKING_URL 로 바꿀 수 있고, 기본은 같은 도메인의 /api/ranking 입니다. */

export interface RankEntry {
  name: string
  seconds: number
  at: number
}

export interface Board {
  /** 상위 목록 */
  entries: RankEntry[]
  /** 전체 등록 수 */
  total: number
  /** 내 기록의 등수 (1부터) */
  rank: number
  /** 방금 등록한 줄의 시각 (등록 응답에만 있음). 내 줄을 찾아 표시하는 데 씁니다 */
  at?: number
  /** 서버가 아니라 이 기기에만 저장된 결과인지 */
  local: boolean
}

const API = import.meta.env.VITE_RANKING_URL ?? '/api/ranking'
const LOCAL_KEY = 'memento:ranking'
const NAME_KEY = 'memento:nickname'
export const NAME_MAX = 8

export function rememberedName(): string {
  return localStorage.getItem(NAME_KEY) ?? ''
}

export function rememberName(name: string): void {
  localStorage.setItem(NAME_KEY, name)
}

/** 이름 다듬기: 공백 정리 + 길이 제한 */
export function cleanName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX)
}

// ── 이 기기 저장 ──────────────────────────────────────
function readLocal(): RankEntry[] {
  try {
    const rows = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]')
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

function localBoard(rows: RankEntry[], seconds: number, limit: number): Board {
  const sorted = [...rows].sort((a, b) => a.seconds - b.seconds || a.at - b.at)
  return {
    entries: sorted.slice(0, limit),
    total: sorted.length,
    rank: sorted.filter((r) => r.seconds < seconds).length + 1,
    local: true,
  }
}

// ── 서버 ─────────────────────────────────────────────
async function callApi(path: string, init?: RequestInit): Promise<Board> {
  const res = await fetch(API + path, init)
  if (!res.ok) throw new Error(`ranking ${res.status}`)
  const body = (await res.json()) as Omit<Board, 'local'>
  return { ...body, local: false }
}

/** 지금 기록이 몇 등인지 + 상위 목록 */
export async function fetchBoard(seconds: number, limit = 10): Promise<Board> {
  try {
    return await callApi(`?seconds=${encodeURIComponent(seconds)}&limit=${limit}`)
  } catch {
    return localBoard(readLocal(), seconds, limit)
  }
}

/** 이름과 함께 등록하고 갱신된 랭킹을 돌려줍니다 */
export async function register(name: string, seconds: number, limit = 10): Promise<Board> {
  try {
    return await callApi('', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, seconds }),
    })
  } catch {
    const rows = readLocal()
    const at = Date.now()
    rows.push({ name, seconds, at })
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(rows.slice(-500)))
    } catch {
      /* 저장 공간이 없어도 화면은 보여줍니다 */
    }
    return { ...localBoard(rows, seconds, limit), at }
  }
}
