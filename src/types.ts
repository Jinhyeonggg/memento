export interface MemeDef {
  id: string
  name: string
  caption: string
  /** 고정 이미지 — 매칭 전 카드에 표시 (필수) */
  image: string
  /** 짧은 오디오 — 매칭 전 소리 카드를 뒤집으면 전체 재생 (필수) */
  audioShort: string
  /** 전체 오디오 — 영상 없이 이미지+전체오디오로 연출할 때 (선택) */
  audioFull?: string
  /** 매칭 연출용 영상/움짤 (선택).
   *  mp4/webm/mov → 영상 자체 소리로 재생 (전체오디오+영상 한 파일)
   *  gif/svg/webp → 움짤로 표시하고 소리는 audioFull(없으면 audioShort) */
  video?: string
}

export interface GameConfig {
  /** 한 판에 나오는 밈 개수. 밈이 더 많으면 매판 무작위로 이만큼 뽑습니다 (4×4 = 8) */
  pairs: number
  mismatchFlipbackMs: number
  celebrationMinMs: number
}

export interface Strings {
  title: string
  ribbon: string
  tagline: string
  loading: string
  start: string
  startHint: string
  howto: string
  bestLabel: string
  hudLabel: string
  clearTitle: string
  newBest: string
  retry: string
  share: string
  shareText: string
  shareCopied: string
  skipHint: string
  testTitle: string
  testDesc: string
  testYes: string
  testNo: string
  fixTitle: string
  fixIos: string[]
  fixAndroid: string[]
  fixNote: string
  retest: string
  skipTest: string
  rankPreview: string
  rankFirst: string
  askRegister: string
  nicknamePlaceholder: string
  register: string
  registering: string
  registerLater: string
  needNickname: string
  registered: string
  boardTitle: string
  boardEmpty: string
  boardMore: string
  boardTotal: string
  localOnly: string
  boardFailed: string
}

export type CardKind = 'img' | 'snd'

export interface Card {
  memeId: string
  kind: CardKind
}
