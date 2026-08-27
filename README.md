# 밈짝 — 한국인만 풀 수 있는 카드찾기

짤 카드와 소리 카드의 짝을 맞추는 모바일 웹 메멘토 게임. 4×4 (한 판에 밈 8개), 시간 기록제.

## 실행

```bash
npm install
npm run dev        # 게임    → http://localhost:5173
npm run studio     # 밈 제작 → http://localhost:5175
npm run build      # dist/ 에 정적 빌드 (배포용)
```

게임을 `?debug`로 열면 카드에 `data-meme` 속성이 붙어 테스트하기 편합니다.

## 밈 만들기 — 밈 스튜디오

`npm run studio` 로 여는 작업 도구입니다. 유튜브 링크 하나로 게임에 필요한 파일 4개를 다 뽑습니다.

1. **넉넉하게 받기** — 링크와 시작 시간을 넣고 `영상 받기`. 자를 지점 앞뒤로 몇 초 여유를 두세요.
   **끝을 비우면 영상 끝까지** 받습니다 (초 단위 반올림 없이 정확히 끝까지).
   링크를 붙여넣으면 제목과 길이를 미리 확인해주고, 영상 길이를 벗어난 구간은 받기 전에 막아줍니다.
   내부적으로 `ytvid` (yt-dlp)를 씁니다. 받은 작업본은 `.studio/` 에 남아서, 구간을 다시 손봐도 재다운로드가 없습니다.
   같은 밈으로 다시 받으면 이전 다운로드를 멈추고 새로 시작하니, 받는 도중에 새로고침해도 파일이 꼬이지 않습니다.
2. **소리 들으면서 구간 정하기** — 파형 위의 시작 바·끝 바를 끕니다.
   - `반복재생`을 켜 둔 채로 바를 끌면 **소리가 실시간으로 바뀝니다**.
   - 바를 끌 때마다 그 지점 소리를 짧게 들려줍니다 (`바 움직일 때 소리`).
   - **본편** 탭 = 매칭 후 (영상 + 전체오디오), **미리듣기** 탭 = 매칭 전 (짧은오디오).
   - 파형 빈 곳을 클릭하면 영상이 그 위치로 가고, `이 장면을 짤로` 로 카드에 쓸 이미지를 잡습니다.
   - 단축키: <kbd>Space</kbd> 반복재생 · <kbd>←</kbd><kbd>→</kbd> 선택한 바 0.02초 (Shift = 0.005초) · <kbd>Tab</kbd> 구간 전환
3. **크기 자르기** — `영상` 과 `짤` 두 탭이 있고, **각각 따로** 자를 수 있습니다.
   비율(`전체 / 자유 / 1:1 / 3:4 / 9:16`)을 고르면 크롭 상자가 뜨고, 끌어 옮기거나 모서리로 크기를 조절합니다.
   비율 프리셋을 고르면 모서리를 어떻게 끌어도 그 비율이 유지됩니다.
   지금 편집하지 않는 쪽은 점선으로 겹쳐 보여줍니다.

   | 탭 | 무엇에 적용되나 | 추천 |
   |---|---|---|
   | **영상** | 매칭 후 연출에 재생되는 mp4 | `전체` 또는 `자유` — 연출 칸이 짤 비율에 맞춰 늘어나므로 굳이 안 잘라도 됩니다 |
   | **짤** | 카드에 보이는 사진 | **`3:4`** — 카드가 3:4라 딱 맞게 채워집니다 |

   짤 탭에는 `영상과 같게` 선택지가 하나 더 있고, 이게 기본값입니다.
4. **저장** — 이름/대사를 넣고 `잘라서 저장`. 아래 4개가 만들어지고 `memes.json`에 등록됩니다.
   짤 비율만 고쳤을 땐 **`짤만 저장`** 을 누르면 영상·소리는 그대로 두고 사진만 다시 만듭니다 (훨씬 빠릅니다).

| 파일 | 쓰임 |
|---|---|
| `{id}.jpg` | 매칭 전 카드에 보이는 짤 |
| `{id}.short.mp3` | 매칭 전 소리 카드를 뒤집으면 재생 |
| `{id}.full.mp3` | 매칭 후 전체 오디오 (영상 안 쓸 때) |
| `{id}.mp4` | 매칭 연출 영상 (자른 크기 기준 최대 720px, h264, 소리 포함) |

`매칭 연출에 영상 사용`을 끄면 mp4를 만들지 않고 짤 + 전체오디오로 연출합니다.

구간과 크롭은 `.studio/{id}.json`에 남아서, 목록에서 그 밈을 다시 누르면 바·크롭 상자가 그대로 복원됩니다.

밈을 8개보다 많이 등록해도 됩니다 — 한 판에 `config.json`의 `pairs`(기본 8)개가 무작위로 나옵니다.

### 이미 만든 밈의 짤 비율만 고치기

카드는 3:4인데 짤이 와이드(16:9)면 위아래에 흐린 여백이 생깁니다. 꽉 채우고 싶으면 짤만 3:4로 다시 자르면 됩니다.
작업본(`.studio/*.mp4`)이 남아 있으면 **재다운로드 없이** 바로 고칠 수 있습니다.

밈 하나에 20초쯤 걸립니다:

1. `npm run studio` → 왼쪽 목록에서 밈 클릭 (작업본이 있으면 바로 편집 화면이 뜹니다)
2. 영상 아래 **`짤`** 탭 클릭
3. **`3:4`** 누르기 → 크롭 상자를 끌어 인물이 잘 보이는 위치로 옮기기
4. 다른 장면을 쓰고 싶으면 파형 빈 곳을 클릭해 영상을 옮기고 `이 장면을 짤로`
5. **`짤만 저장`** — 영상·소리는 그대로, 사진만 다시 만듭니다
6. 다음 밈으로

`짤 미리보기 (자른 영역)` 에 결과가 실시간으로 보이니 저장 전에 확인할 수 있습니다.
전부 끝나면 `git add -A && git commit -m "짤 비율 조정" && git push` 로 올리고, Vercel이 자동 재배포합니다.

## 손으로 밈 편집하기

**`public/content/memes.json`** — 스튜디오를 안 쓰고 직접 파일을 넣어도 됩니다.
파일은 `public/assets/memes/` 에 두고 경로만 연결하세요.

```jsonc
{
  "id": "muyaho",                             // 고유 id (영문/숫자/-/_)
  "name": "무야호",                            // 관리용 이름 (alt 텍스트)
  "caption": "무야호~!",                       // 매칭 연출에 크게 뜨는 대사
  "image": "assets/memes/muyaho.jpg",         // 고정이미지 (필수)
  "audioShort": "assets/memes/muyaho-s.mp3",  // 짧은오디오 (필수)
  "video": "assets/memes/muyaho.mp4",         // 전체오디오+영상 (선택)
  "audioFull": "assets/memes/muyaho.mp3"      // 영상 없을 때 전체오디오 (선택)
}
```

- `video`가 mp4/webm/mov면 **영상 자체 소리**로 재생합니다.
- `video` 자리에 gif를 넣으면 움짤로 보여주고 소리는 `audioFull`(없으면 `audioShort`)이 담당합니다.
- 셋 다 없으면 고정이미지 + 짧은오디오로 연출합니다.

## 게임 제목·문구 수정

**`public/content/strings.json`** — 화면에 보이는 모든 텍스트가 여기 한 곳에 있습니다.
고치고 새로고침하면 바로 반영됩니다 (빌드 불필요).

| 키 | 어디에 나오나 |
|---|---|
| `title` | 로고 (타이틀 화면 큰 글씨) |
| `ribbon` | 로고 위 빨간 리본 |
| `tagline` / `howto` | 로고 아래 설명 |
| `start` / `startHint` | 시작 버튼과 그 아래 작은 글씨 |
| `hudLabel` | 게임 중 타이머 앞 글씨 |
| `skipHint` | 매칭 연출의 "탭해서 넘기기" |
| `clearTitle` / `newBest` | 결과 화면 상단 |
| `rankPreview` / `rankFirst` | 등록 전 등수 안내 (`{rank}` 자리에 숫자) |
| `askRegister` / `nicknamePlaceholder` / `register` / `registerLater` | 랭킹 등록 |
| `registered` | 등록 후 문구 (`{rank}` 자리에 숫자) |
| `boardTitle` / `boardTotal` / `boardEmpty` | 랭킹보드 (`{total}` 자리에 숫자) |
| `share` / `shareText` | 공유 (`{title}`, `{time}` 자리 채워짐) |

`{rank}`, `{total}`, `{title}`, `{time}` 같은 중괄호는 숫자가 들어갈 자리라서 지우면 안 됩니다.

링크 공유 미리보기(카톡 등) 제목은 `index.html` 상단 `<title>`/`og:` 태그라, 제목을 바꾸면 거기도 같이 고쳐야 합니다.

## 링크 미리보기 (카톡·인스타 썸네일)

카톡이나 인스타 DM으로 링크를 보내면 뜨는 이미지는 **`public/og.jpg`** (1200×630) 입니다.
제목·설명은 `index.html` 의 `og:` 태그에서 고칩니다.

썸네일을 다시 만들려면 원본 HTML을 열어 고친 뒤 1200×630으로 스크린샷하고 jpg로 저장하면 됩니다.
(카드에 들어간 짤을 바꾸려면 `og.html` 안의 `<img src>` 경로만 바꾸세요.)

**주소가 절대경로여야 합니다.** 카톡은 상대경로 이미지를 읽지 못합니다.
`index.html` 의 `%SITE_URL%` 은 빌드할 때 자동으로 바뀝니다:

1. `SITE_URL` 환경변수가 있으면 그 값
2. 없으면 Vercel이 주는 운영 도메인(`VERCEL_PROJECT_PRODUCTION_URL`)
3. 그것도 없으면 `http://localhost:5173`

Vercel에 커스텀 도메인을 붙였다면 환경변수 `SITE_URL=https://내도메인.com` 을 추가하고 재배포하세요.

**카톡은 미리보기를 오래 캐시합니다.** 썸네일을 바꿨는데 예전 게 뜨면
[카카오 디버거](https://developers.kakao.com/tool/debugger/sharing) 에서 URL을 넣고 `캐시 초기화` 를 누르세요.

## 랭킹보드

등급(밈고인물/밈잘알)은 없애고 **시간 등수**만 남겼습니다. 게임을 끝내면:

1. `이 기록이면 N등` 으로 등수를 먼저 보여주고
2. 닉네임(최대 8자)을 받아 `랭킹 등록` — 안 하고 넘어갈 수도 있습니다
3. 등록하면 랭킹보드에서 내 줄이 노란색으로 표시됩니다

닉네임은 다음 판에 자동으로 채워집니다.

**저장 위치** — 같은 도메인의 `/api/ranking` 에 요청하고, 실패하면 그 기기에만 저장하며
"지금은 이 기기에만 저장됩니다" 라고 알려줍니다. 서버가 죽어도 게임은 그대로 돌아갑니다.

- 개발 중(`npm run dev`): `vite.config.ts` 안의 개발용 API가 `.studio/ranking.json` 에 기록
- 배포 후: `api/ranking.js` (Vercel 서버리스 함수)가 Supabase에 기록
- 다른 주소를 쓰려면 `.env` 에 `VITE_RANKING_URL=https://...`
- 닉네임 8자 제한과 기록 범위(3~3600초)는 서버에서 다시 확인합니다

## 배포 (Vercel + Supabase)

### 1. Supabase에 테이블 만들기

[supabase.com](https://supabase.com) 에서 프로젝트를 만들고 (무료), **SQL Editor** 에 아래를 붙여넣고 실행합니다.

```sql
create table public.rankings (
  id         bigint generated always as identity primary key,
  name       text   not null,
  seconds    double precision not null,
  at         bigint not null,
  created_at timestamptz not null default now()
);

-- 빠른 순 정렬용
create index rankings_rank_idx on public.rankings (seconds asc, at asc);

-- 정책을 만들지 않으므로 공개 키(anon)로는 아무도 접근할 수 없습니다.
-- 서버 함수가 쓰는 service_role 키만 읽고 쓸 수 있습니다.
alter table public.rankings enable row level security;
```

**Settings → API** 에서 두 값을 복사해 둡니다.
- `Project URL` (예: `https://abcdefgh.supabase.co`)
- `service_role` 키 — **절대 공개하지 마세요.** 서버에만 넣습니다.

**같은 SQL Editor에서 기록용 테이블도 만들어 둡니다** (접속·플레이·이탈 로그, 아래 "이용 기록" 참고).

```sql
create table public.events (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  session_id text not null,          -- 탭 단위 (한 번의 방문)
  visitor_id text not null,          -- 기기 단위 (재방문 판별)
  name       text not null,          -- visit | start | clear | register | retry | leave
  screen     text,                   -- title | game | result
  elapsed_ms integer,                -- 페이지 연 뒤 지난 시간
  play_ms    integer,                -- 실제 게임 시간
  seconds    double precision,       -- 클리어 기록
  matched    integer,                -- 나갈 때 맞춘 짝 수
  pairs      integer,                -- 그 판의 총 짝 수
  referrer   text,
  source     text,                   -- instagram | kakao | direct ...
  browser    text,                   -- instagram-inapp | safari | chrome ...
  device     text,                   -- mobile | tablet | desktop
  os         text,
  viewport   text
);

create index events_at_idx on public.events (at desc);
create index events_name_idx on public.events (name, at desc);
create index events_session_idx on public.events (session_id);

alter table public.events enable row level security;
```

### 2. GitHub에 올리기

```bash
git add -A
git commit -m "짤랑 게임"
git push -u origin main
```

### 3. Vercel에 연결

1. [vercel.com](https://vercel.com) → **Add New… → Project** → GitHub 저장소 선택
2. Framework 는 **Vite** 로 자동 인식됩니다 (Build `npm run build`, Output `dist`)
3. **Environment Variables** 에 두 개를 추가합니다 (Production/Preview/Development 모두 체크)

   | Name | Value |
   |---|---|
   | `SUPABASE_URL` | 1번에서 복사한 Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | 1번에서 복사한 service_role 키 |

4. **Deploy**

`api/ranking.js` 는 Vercel이 자동으로 서버리스 함수로 올려줍니다. 따로 설정할 게 없습니다.

### 4. 확인

- 게임을 한 판 끝내고 닉네임을 등록해봅니다.
- 결과 화면 아래에 "지금은 이 기기에만 저장됩니다" 가 **안 보이면** 서버에 잘 저장된 것입니다.
- 보인다면 환경변수 이름·값을 다시 확인하고 재배포하세요. Vercel 대시보드의 함수 로그에 원인이 찍힙니다.

### 환경변수를 바꾼 뒤에는

Vercel은 환경변수를 바꿔도 자동 재배포하지 않습니다. **Deployments → 맨 위 배포 → Redeploy** 를 눌러주세요.

## 게임 설정

**`public/content/config.json`**

- `pairs`: 한 판에 나오는 밈 개수 (4×4 = 8)
- `mismatchFlipbackMs`: 실패 시 다시 뒤집히기까지 시간
- `celebrationMinMs`: 매칭 연출 최소 노출 시간 (오디오/영상이 끝나면 닫히고, 탭하면 스킵)

## 이용 기록 (접속·플레이·이탈)

나중에 분석할 수 있게 **Supabase `events` 테이블에 쌓기만** 합니다. 화면에 보여주는 대시보드는 없습니다.
기록이 실패해도 게임은 그대로 돌아갑니다.

**남는 이벤트**

| 이벤트 | 언제 | 같이 남는 값 |
|---|---|---|
| `visit` | 페이지를 열었을 때 | 유입 경로, 기기, 브라우저 |
| `start` | `게임 시작` 을 눌렀을 때 | |
| `clear` | 다 맞췄을 때 | 기록(초), 짝 수 |
| `register` | 랭킹에 이름을 올렸을 때 | 기록(초) |
| `retry` | `다시 도전` 을 눌렀을 때 | |
| `leave` | 화면을 벗어났을 때 (탭 전환·닫기) | 머문 시간, 그때 화면, 맞춘 짝 수 |

`leave` 는 `sendBeacon` 으로 보내서 페이지를 닫아도 전송됩니다.
앱을 나갔다 돌아오면 다음 이탈도 다시 기록되므로, 분석할 땐 세션별 **마지막** `leave` 를 보면 됩니다.

**개인정보** — IP나 원본 User-Agent 문자열은 저장하지 않습니다. 브라우저·기기·OS 종류로만 분류해 남기고,
방문자 구분은 브라우저에 저장한 무작위 id 로만 합니다. 닉네임은 랭킹에 직접 올린 것만 남습니다.

### 나중에 볼 때 쓰는 쿼리

Supabase SQL Editor 에 붙여넣으면 됩니다.

```sql
-- 날짜별 방문자 / 세션 / 게임 시작 / 클리어
select date(at at time zone 'Asia/Seoul') as 날짜,
       count(distinct visitor_id)                                as 방문자,
       count(distinct session_id)                                as 세션,
       count(*) filter (where name = 'start')                    as 시작,
       count(*) filter (where name = 'clear')                    as 클리어
from events group by 1 order by 1 desc;

-- 유입 경로별 (인스타·카톡·직접 등)
select source, count(distinct session_id) as 세션,
       count(*) filter (where name = 'clear') as 클리어
from events group by 1 order by 2 desc;

-- 어디서 이탈했나 (세션마다 마지막 leave 기준)
select screen as 이탈화면, count(*) as 인원,
       round(avg(elapsed_ms)/1000.0, 1) as 평균체류초,
       round(avg(matched), 1) as 평균맞춘짝
from (select distinct on (session_id) * from events
      where name = 'leave' order by session_id, at desc) t
group by 1 order by 2 desc;

-- 클리어 기록 분포
select round(avg(seconds), 1) as 평균초, min(seconds) as 최고기록,
       percentile_cont(0.5) within group (order by seconds) as 중앙값,
       count(*) as 판수
from events where name = 'clear';

-- 시작한 사람 중 몇 %가 끝까지 했나
select round(100.0 * count(distinct session_id) filter (where name = 'clear')
             / nullif(count(distinct session_id) filter (where name = 'start'), 0), 1) as 완주율
from events;
```

**개발 중에는** Supabase 대신 `.studio/events.jsonl` 에 한 줄씩 쌓입니다 (git에 올라가지 않습니다).

## 휴대폰에서 소리 (아이폰 / 갤럭시)

소리가 게임의 핵심이라 모바일 제약을 다음과 같이 처리했습니다.

| 상황 | 처리 |
|---|---|
| 자동재생 차단 | 타이틀의 `게임 시작` 탭에서 오디오를 엽니다 |
| **아이폰 왼쪽 무음 스위치** | 게임을 "미디어 재생"으로 선언해 스위치를 무시합니다 (아래 설명) |
| 전화·알림·앱 전환 후 먹통 | 화면에 돌아오면 오디오를 자동으로 되살립니다 |
| 연출 영상에 소리 | 카드를 탭한 그 순간에 재생을 시작해 차단을 피합니다 |

### 아이폰 무음 스위치

iOS에서 **Web Audio는 무음 스위치의 영향을 받습니다** (HTML 오디오는 안 받습니다).
그냥 두면 스위치를 내린 사람은 게임 소리를 하나도 못 듣습니다. 그래서:

- **Safari**: `navigator.audioSession.type = 'playback'` 으로 미디어 재생임을 선언 (정식 방법)
- **그 외 / 예전 iOS**: 무음 mp3(`src/silent-audio.ts`)를 계속 틀어 오디오를 미디어 채널로 넘김

두 방법 모두 "미디어" 취급이라, 게임을 켜면 **듣고 있던 음악은 멈춥니다**. 소리가 곧 게임 규칙이라 이 편이 맞다고 봤습니다.
음악과 같이 재생되게 하려면 `src/audio.ts` 의 `unlock()` 에서 `'playback'` 을 `'ambient'` 로 바꾸면 되지만,
그러면 무음 스위치를 내린 사람은 다시 소리를 못 듣습니다.

### 실제 기기에서 확인할 것

배포 후 아이폰·갤럭시에서 직접 해보세요. 자동으로는 검증되지 않는 부분입니다.

1. **아이폰 무음 스위치를 내린 채로** 게임 시작 → 카드 소리가 나는가 (가장 중요)
2. 미디어 볼륨을 올려둔 상태인가 (벨소리 볼륨과 별개입니다)
3. 매칭 성공 연출에서 영상 소리가 나는가
4. 게임 중 홈으로 나갔다가 돌아왔을 때 소리가 계속 나는가
5. 전화를 받거나 알림이 온 뒤에도 소리가 계속 나는가
6. 이어폰(유선·블루투스)을 꽂았을 때, 그리고 도중에 뺐을 때
7. 인스타 DM·카톡의 인앱 브라우저로 링크를 열었을 때 (여기가 제일 까다롭습니다)
8. 갤럭시 크롬, 그리고 삼성 인터넷 브라우저

안 되는 경우가 있으면 어느 항목인지 알려주시면 그에 맞게 대응할 수 있습니다.

## 동작 메모

- 타이머는 **첫 카드를 뒤집는 순간** 시작되고, 매칭 연출 동안은 **일시정지**됩니다 (클립 길이가 밈마다 달라도 공정).
- 최고기록은 브라우저 localStorage(`memento:best`)에 저장됩니다.
- iOS 오디오 제한은 타이틀의 "게임 시작" 탭에서 해제되고, 소리 있는 영상은 카드 탭 제스처 안에서 재생을 시작하므로 자동재생 차단에 걸리지 않습니다.
- 영상은 그 판에 뽑힌 8개만 미리 버퍼링합니다 (밈 풀이 커져도 첫 로딩이 늘지 않게).
