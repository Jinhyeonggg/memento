/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 랭킹 API 주소. 비워두면 같은 도메인의 /api/ranking 을 씁니다. */
  readonly VITE_RANKING_URL?: string
  /** 기록(접속·플레이·이탈) API 주소. 비워두면 /api/log 를 씁니다. */
  readonly VITE_LOG_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
