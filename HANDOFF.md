# 연주 영상 편집기 — 작업 인수인계 (2026-10-24)

이 브랜치(`source`)는 편집기의 **소스 코드**입니다. `main` 브랜치에는 빌드된 `index.html`만 있고 GitHub Pages로 배포됩니다.

## 작업 방식 (매 수정마다)
1. 소스 받기: `git clone -b source https://github.com/osp2ow/video-edit pve` → `cd pve && npm install`
2. 수정 후 빌드: `node build.mjs` → `deploy/video-editor/index.html`, `dist/editor.html`, `dist/index.html` 생성
3. 타입 검사: `npx tsc -p . --noEmit`
4. 배포: `deploy/video-editor/index.html`을 `main` 브랜치(`video-edit` 저장소 루트)의 `index.html`로 복사 → 커밋 → push
   - 커밋 작성자: `-c user.name=osp2ow -c user.email=osp2ow@gmail.com`
5. 아티팩트(미리보기) 갱신: `dist/editor.html`을 https://claude.ai/artifact/Ge4k7G9HmJNqfM8g6CoP72 에 다시 게시
6. 소스도 이 `source` 브랜치에 커밋·push (안 하면 다음 세션에서 사라짐)
7. 답변은 한국어로

## 구조 (src/)
- `model.ts` — Project 데이터, 템포 지도(tempoSegs: 악보 조각별 BPM), 영상 조각(Clip.src), 녹음본(recAt, RecClip, MAIN_REC 조각), shiftProject(앞쪽 빈 구간 정리)
- `player.ts` — 소리 엔진: 녹음본(메인 시계)·추가 녹음본·메트로놈을 타임라인 시간에 맞춰 예약
- `transport.ts` — 재생 시계. 영상들(<video>)이 녹음본 시계를 따라감 (드리프트 보정)
- `App.tsx` — 전체 상태·파일 넣기(영상 추가, 녹음본 추가, 악보 추가)·클라우드 저장/열기·자동 분석
- `Timeline.tsx` — 타임라인 (자르기 I, 끌어서 여러 개 선택, Ctrl/Cmd+클릭, Cmd+A, 악보 BPM 입력칸)
- `effects.ts` / `render.ts` — 한 프레임 그리기 (미리보기·추출 공통), 악보 카드, 자막(자막별 위치 Caption.pos)
- `exporter.ts` — MP4 추출 (WebCodecs + mp4-muxer), 소리 합치기
- `sheet.ts` — 악보 오선·마디선 인식 (드럼·기타 타브)
- `analysis.ts` — 템포·첫 박·싱크 분석
- `audiofile.ts` — 큰 영상(mov/mp4)에서 소리 트랙만 골라 작은 m4a로 만들기 (분석·추출 소리에 사용, 안 되면 파일 전체로)
- `cloud.ts` / `CloudUI.tsx` — Firebase(로그인·Firestore·Storage), 모든 선생님 공동 프로젝트
- 테스트: `test/*.mjs` (Playwright, 헤드리스 크롬). 테스트용 영상·악보·녹음 파일은 저장소에 없음

## 최근 완료
- 썸네일 사진: [바꾸기](자리·크기 유지)·[✕ 빼기] 버튼, 미리보기 빈 곳 누르면 배경 사진 선택, Delete/Backspace로 빼기 · '처음 설정으로'는 한 번 더 묻고, 지우기 전 설정을 백업(localStorage pve.thumbDefaults.bak + 클라우드 thumbDefaultsBak)해 [되돌리기]
- 사진만으로 썸네일: 영상 없이도 [썸네일] 버튼이 켜짐, ThumbDialog src 선택 사항 — 첫 사진이 배경(화면 가득), 미리보기에 사진 끌어다 놓기(편집 화면 악보로 안 넘어가게 막음) · test/thumbphoto.mjs
- 녹음본 볼륨 키우기 + 추천 음량: 볼륨을 dB로(−30~+12dB) 조절, 🎯 추천 음량 맞추기(−14 LUFS, BS.1770 측정 src/loudness.ts), 재생은 WaveShaper 소프트 리미터(−1dB), 추출은 진짜 최고점 리미터(−1.5dBTP 목표 → 실측 −1.0dBTP) · test/loudness.mjs
- 12/12 자막 ① 타임라인 자막 줄: 겹친 자막은 위아래 칸(최대 4칸, 칸 높이 22px)으로 — laneOf(시작 순, 비는 첫 칸), setCapLanes가 CROW·K_Y·F_Y·ROWS_Y(이제 let)를 바꿔 아래 줄들이 내려감(geo()에서 매번). captionAt(clientX, clientY)는 누른 칸의 자막만. ② 글자 크기를 자막마다: CAP_SHARED에서 size 빠짐 → c.style.size, 자막 패널 크기 위 [크기: 이 자막만 / 모든 자막에](sizeScope, 기본 이 자막만; '모든 자막에'는 공통 크기 + 자막별 크기 지움). ③ 타자·단어씩 속도 CaptionStyle.typeSpeed(1초 글자 수, 없으면 예전 글자당 0.05초·최대 1.2초) — 자막 패널 등장 효과 아래 슬라이더. ④ 등장 효과 추가: 위에서·왼쪽에서·오른쪽에서·확대·통통·흐림→선명·흔들림·펼치기·단어씩 (render.drawCaption switch). 점검 훅 `__pveSet(patch)`, `node test/captions2.mjs grad.mp4 [폴더]`
- 12/02 타임라인 격자(로직 Division처럼): 도구줄 [격자 자동/1/4/1/8/1/12 셋잇단/1/16/1/24 셋잇단] (localStorage pve.division, 박자와 안 맞는 건 비활성). snapUnit이 고른 격자 칸(마디 ÷ beatsPerBar×d/beatUnit) — 너무 축소돼 칸이 4px보다 좁으면 박. 박보다 잘게 나눈 선을 snapUnit대로 그림(자동이면 확대한 만큼): 8분 자리 조금 진하게, 셋잇단은 주황빛. unitName에 셋잇단 이름. 새 코드표(placeChord)는 격자를 골랐으면 재생 위치를 그 칸에 맞춰 시작·앞 코드표도 거기서 끝(model.snapDiv·divisionPerBar). 주의: p.beatUnit은 기본값이 없음(undefined = 4). 점검 `node test/division.mjs 영상 [폴더]`
- 12/02 다음 코드 미리 보기: render.drawCaptions가 코드표(타브 지판 제외)를 그린 뒤 nextChord(지금 코드표 끝 즈음 이후 가장 먼저 시작하는 코드표)를 0.42배 크기로 지금 코드표 오른쪽(지판 윗선 맞춤)에 — 오른쪽이 모자라면 아래(지판 왼쪽선 맞춤)에, '다음 ›' 글자와 함께, 지금 코드표와 같이 나타나고 사라짐(알파 0.85). 켜기/끄기: 코드표 패널 [다음 코드 미리 보기] (fx.chordNextOff, 기본 켬). 썸네일의 '코드표 같이'에도 같이 나옴. 점검 `node test/chordnext.mjs grad.mp4 [폴더]`
- 12/01 썸네일: ① 편집 화면의 좌우·상하 반전(기준 영상 MAIN의 그 비율 xf.flipX/Y)을 그대로 — 화면 가운데 기준으로 뒤집고 위치 옮기기 방향은 화면 그대로(pan 부호 반대). ② [악보 카드 같이] [코드표 같이] 체크(기본 끔, '이 설정을 기본값으로'에 포함): App이 overlay로 그 장면의 기준 영상 시간 → 타임라인 시간(그 장면이 놓인 조각) 바꿔서 effects.drawCardLayer(악보 카드 + 코드표 자막만, 타브 지판 포함)를 영상과 같은 자리·크기로. 글자 어둡게 막 위, 이미지·제목 아래. 점검 `node test/thumbopts.mjs grad.mp4 타브.pdf`
- 12/01 음원(녹음본)을 박에 맞추기: ① 마디 위치 자동 판단(App 마디 effect) 끝에 녹음본이 있으면 음원 시작(recAt)이 박 눈금에 오도록 눈금을 옮김 (감지값과 0.07초·⅛박 안일 때만 — 앞에 빈 소리 있는 음원은 그대로). ② [자동 맞춤] 버튼: 싱크 후 alignGridToRec()가 눈금을 음원 시작의 가장 가까운 박으로(함수형 갱신, 마디 번호·템포·영상/녹음본 위치는 그대로). ③ 타임라인 [🧲 박에 붙이기 켬/끔] (localStorage pve.magnet, 기본 켬): 모든 끌기의 박 붙이기를 켜고 끔(Alt는 반대로 잠깐, Timeline free(e)). 녹음본 끌기(slipDrag)는 켬이면 음원 시작이 지금 확대 단위 눈금(magnet)에 붙음, 끔이면 자유·Shift ⅕ 정밀. ④ 녹음본 조각을 고르면 도구줄에 미세 조정 [−10ms][−1][시작 초][+1][+10ms][박에 맞추기]. 확인: 부드러운 소리 음원에서 예전엔 눈금이 음원 시작과 22.6ms 어긋났고 이제 0 (`node test/beatmag.mjs 영상 음원`)
- 12/01 손 따라가기 후 클라우드 저장 실패 고침: Firestore는 '배열 안의 배열'을 받지 않는데 Follow.tr이 [[…],[…]]이라 프로젝트 저장이 통째로 거부됐음 → 두 줄 ta/tb로 저장(tracksOf가 옛 tr도 읽음), cloud.ts fixDoc이 저장 직전 옛 형식을 바꿈. 가짜 Firebase(test/fake-firebase.js)도 이제 배열 안의 배열을 거부. 점검: `node test/followsave.mjs 영상` (예전 버전은 FAIL 4개로 재현)
- 11/27 화면 반전: VideoXf.flipX/flipY (화면 탭 '영상 화면'의 [⇋ 좌우 반전] [⇅ 상하 반전], 영상·앵글마다·비율마다). drawVideo가 영상 사각형 가운데 기준으로 뒤집어 그림(inner=true로 자기 자신 호출, 자르기는 화면 기준이 유지되게 좌우/상하 바꿔 넘김). 손 따라가기도 손 위치를 같이 뒤집음
- 11/27 코드표 자리 고정: chordGeom이 기준 모양(이름 칸 1.25gh 고정 · 'n fr' 칸 포함)으로 자리를 잡아 지판 칸(gx, gy)이 코드 이름 길이·시작 프렛과 상관없이 늘 같은 곳. 이름은 지판 바로 왼쪽에 오른쪽 맞춤으로(길면 왼쪽으로 늘어남, 화면 밖으로 나가면 글자만 줄임). 코드표 편집 칸의 작은 그림은 centerBox=true로 예전처럼 가운데. 확인: C · C#m7(b5) · G · Bb · 7fr 타브 지판 모두 gx 535.37 / gy 528.09 (1080×1920)
- 11/27 손 따라가기 덜 확대: zoom 1 = 화면 꽉 채움, 1 미만도 허용(슬라이더 왼쪽 끝 = minFollowZoom = 영상 폭/높이 전체가 보이는 배율, 0.05 단위로 내림). 화면보다 좁은 방향은 가운데 고정·넓은 방향만 손을 따라감. 빈 곳은 VideoXf.bg='blur' → drawVideo가 같은 장면을 꽉 채워 흐리고 어둡게(blur 3.5%·밝기 55%) 먼저 깔고 그 위에 영상
- 11/27 악보 카드 켜기/끄기: 타임라인의 [악보 카드 보임/꺼짐] 버튼을 악보가 없어도 보이게(fx.sheetHidden), 빈 카드 안내에 '타임라인 버튼으로 끄기' 한 줄
- 11/27 손 따라가기(자동 짐벌): 화면 탭 '영상 화면' 아래 `.follow-box` → [이 영상에서 손 찾기]. handtrack.ts: MediaPipe Hands(jsdelivr @mediapipe/hands 0.4.1675469240, 브라우저 안에서만)로 0.2초마다 장면을 넘겨 두 손 위치 기록. 멀리서 찍어 손이 작으면 화면 전체로는 못 찾아서 → 직전 손 자리 둘레를 확대해 찾고, 놓치면 겹치는 정사각형 칸(짧은 변의 62%)으로 훑음(hands.reset()으로 칸마다 새로). 두 손은 처음엔 화면 왼쪽/오른쪽, 그 뒤엔 직전 위치와 이어지게. project.follow[영상 id] = {on, zoom, smooth, hand(-1 자동=좌우로 많이 움직이는 손), step, tr:[왼쪽 손 xy…, 오른쪽 손 xy…], dz}. follow.ts: 빈칸 채움 → 가운데값 5칸 → '가만히 있는 범위'(보이는 화면의 22%) 벗어날 때만 목표 이동 → 앞뒤 지수 평활 두 번(smooth초) → effects.xfFor가 화면을 꽉 채운 배율×zoom, 손이 가운데(가장자리 넘지 않게)로 화면 변환을 바꿈(미리보기·추출 같이). 점검: `node test/follow.mjs grad.mp4`(가짜 손 경로 `__pveHandStub`), 진짜 모델은 `MP=…/@mediapipe/hands node test/follow.mjs 손영상.mp4 [폴더]` (headless는 느림: 12초 영상 3분)
- 11/25 기타 타브 → 지판 표시: src/tab.ts. 악보 PDF를 읽을 때(fileToPages) 페이지 글자 자리도 읽음(pageGlyphs: 텍스트 PDF는 getTextContent, 주니퍼 기타 타브처럼 글자를 모양(폼 XObject)으로 그린 PDF는 그리기 명령을 따라가며 모양별로 한 번씩 작은 격자에 그려 숫자·X·괄호 본보기와 비교). detectSheet가 6줄 묶음 위 숫자 → TabNote{bar, pos(마디 안 비례, 줄마다 첫 글자 여백 빼고), str(0=6번줄), fret}를 sheet.tab에. 두 자리 숫자는 붙은 글자 합침, 괄호 음(붙임줄)·X는 새 음 아님. 그리기: render.activeCaptions가 코드표 자막이 없는 시간에 가상 코드표 자막(id `__tab`, TAB_ID)을 끼워 넣음 → 코드표와 같은 그림·위치(chordPos)·끌기·모서리 크기 그대로. 점: 그 마디(넓으면 반/4분의1 마디)의 음은 테두리 점, 지금 치는 음은 꽉 찬 점, 0프렛은 왼쪽 O. 이름 없는 코드표는 이름 칸 없이(chordGeom). 켜기/끄기: 파일 패널 악보 아래 `.tab-row`(fx.tabBoardOff). 캡처 그림 타브는 아직 못 읽음. 점검: `node test/tabread.mjs 타브.pdf`(마디별 줄:프렛@위치), `node test/tabboard.mjs 영상 타브.pdf [폴더]`, 훅 `__pveTabAt(t)`
- 11/15 썸네일 창: 오른쪽 설정이 길면 미리보기 칸이 같이 길어지고 그림이 가운데로 내려가서 노트북 창(1288×638)에선 아래가 잘렸음 → `.thumb-view` 위에 붙임(sticky), 그림 최대 높이 100vh-150px. 비율 자체는 바뀐 적 없음 (세로 배치 작업은 ThumbDialog를 건드리지 않음). 참고: test/thumbimg.mjs는 하늘색 로고 그림이 있어야 통과 (다른 그림이면 처음 두 개 FAIL)
- 11/15 (수정) 나란히 배치 기준을 창 너비 1180px 이상으로 낮춤 — 사용자 맥북 창이 약 1290px라 1560px 기준에서는 안 나왔음. 코드표는 기본 접힌 띠(`.chord-col.folded` 44px, `.chord-fold`)로, 누르면 칸으로 펼침(chordOpen, 접기 버튼). 나란히 배치에선 자막을 열어도 코드표를 접지 않음(splitRef). 미리보기 칸 폭 clamp(max(360px,25vw), 높이 기준, 34vw), 재생줄은 2줄로 (시계 글자 작게). 노트북(1288×638)·1440·2000에서 확인
- 11/15 추출 완료 화면에 점검 한 줄(`.ex-info`, blob.exportInfo): 방식(파일에서 직접 풀기/재생하며 받기) · 원본 코덱·fps·장면 간격 들쭉날쭉 비율 · 빠진 장면 수(FrameSource.info: served/repeats/skipped) 또는 놓쳐서 다시 받은 횟수·속도. 사용자 제보 '캡컷 재추출보다 덜 부드러움' 원인 확인용 (아이폰 HEVC MOV, 직접 풀기 실패 → 재생하며 받기 의심)
- 11/15 세로 영상 + 넓은 창(1560px 이상, App의 `winW`): `.app.vert.split` — 미리보기 칸을 더 넓게(`--pvw` clamp(500px, 화면높이 기준, 34vw), 재생줄 2줄), 가운데를 '파일 | 자막 | 코드표' 칸으로 나란히(`.split-col.cap-col/.chord-col`에 CaptionStudio·ChordPanel을 늘 펼쳐 둠, 접기 버튼·미리보기 위 접는 탭 없음, onClose 없으면 버튼 숨김). 두 패널이 같이 보이므로 자막 패널은 `textCap`(코드표를 고른 상태면 없음)만 다룸 — 예전엔 코드표를 고른 채 자막 꾸미기를 만지면 코드표가 바뀌었음. 지판 캔버스는 칸 너비에 맞게 줄어듦(aspect-ratio). 1100~1560px는 예전 세로 배치(접는 패널), 16:9는 그대로 (`VW=2000 VH=994 node test/vertlayout.mjs 세로영상 [폴더]`)
- 11/15 다른 편집기(캡컷 등)에서 만든 영상: ① 미리보기에서 영상 소리가 늘어지고 울렁거림 — transport.follow가 매 화면 재생 속도를 1.04~1.1배로 바꿨는데, 소리 있는 영상은 속도를 바꿀 때마다 브라우저가 소리를 다시 맞추느라 밀려서 끝내 못 따라잡고 계속 출렁였음(측정: 재생 중 90%가 속도≠1, 어긋남 중간값 0.038초). 이제 어긋남 0.05초 넘을 때만 1±5%로 한 번 바꾸고 0.008초 안으로 들어오면 1로(`__corr`), 재생 시작·위치 옮긴 직후 2초는 0.12초까지 봐줌(`__playAt`). 재생 시작 때 영상이 실제로 0.1초 흐른 뒤 그 위치에서 시계 출발(처음 0.05~0.1초 늦게 시작하던 것) → 속도 바뀜 0번, 어긋남 0.002~0.006초. ② 추출본이 뚝뚝 끊김 — 장면 시각이 몇 ms씩 들쭉날쭉한(가변 프레임) 영상을 60fps로 뽑으면 장면이 3번/1번 나옴 → decoder.ts가 장면 칸 번호와 시각으로 직선을 맞춰 1/4 장면 안쪽이면 고른 격자로 맞춤(tsUs, 빠진 장면은 그대로). 점검: `node test/drift.mjs 영상 8`(속도 바뀜·어긋남), `MP4BOX=… node test/judder.mjs 영상 out.mp4 && python3 test/judder_seq.py out.mp4`(원본 장면 번호가 밝기로 들어간 영상: geq=lum='16+8*mod(N,25)'; = 겹침, 2 이상 빠짐)
- 11/15 세로 영상 편집 배치: 화면 비율이 9:16·4:5이면 `.app`에 `vert`(4:5는 `r45`, 자막·코드표 패널 열림은 `cap-on`) — 미리보기(가운데 영역: 미리보기+재생줄+자막 패널)를 왼쪽 끝에 머리줄 아래부터 바닥까지 세로로 길게(폭 = 화면 높이에 맞춘 세로 영상 폭, 최대 40vw/44vw), 파일 목록·오른쪽 패널·타임라인은 그 오른쪽으로. 16:9는 예전 배치 그대로, 1100px 이하 좁은 화면은 예전 한 줄 배치 (`VW=1600 VH=1000 node test/vertlayout.mjs 세로영상 [스크린샷폴더]`)
- 11/15 로고 워터마크를 미리보기에서 직접 옮기기: fx.watermark.at[비율] = 왼쪽 위(화면 비율) — 있으면 그 자리(악보 카드 피하기 안 함). effects가 미리보기에 그린 자리를 logoDrawn에 남기고(점검용 window.__pveLogo), Preview는 PIP와 같은 'pip'/'pipr' 끌기에 pip0.logo로 구분(자막·PIP·카드보다 먼저 잡힘). 모서리 크기 = watermark.size(모든 비율 공통), 더블클릭·↖↗↙↘ 버튼 = 직접 옮긴 자리 지움. HEVC 안내 상자에 '크롬 그래픽 가속 켜기'를 첫 방법으로 (사용자 확인: 가속 켜면 재생됨) (`test/logodrag.mjs 영상 악보 로고`)
- 11/15 영상 화면을 못 읽을 때(아이폰 HEVC·HDR 영상 + 윈도우 크롬 등) 안내가 '영상 소리 분석 완료'에 바로 덮여서 아무 안내 없이 재생·추출 버튼만 꺼져 보이던 문제 → vidErr 상태로 미리보기 자리에 안내 상자를 계속 띄움(onLoadedMetadata videoWidth 0 · onError). 해결 방법 안내: 맥에서 열기 / QuickTime '더 높은 호환성(H.264)'으로 내보내 '바꾸기' / 아이폰 카메라 포맷 '높은 호환성'·HDR 끔. 아직 브라우저 안 자동 변환은 없음 (`test/hevc.mjs 영상 [스크린샷]`, libx265로 만든 HEVC mov로 재현)
- 11/15 로고 워터마크가 악보 카드와 겹치면 카드 바깥으로 비켜 감 (위쪽 로고 → 카드 바로 아래, 아래쪽 로고 → 카드 위). 실제 악보가 보이는 장면만 (미리보기 빈 안내 카드는 무시해 추출과 같게). `test/logo_tr.mjs 영상 악보 로고 스크린샷`
- 11/12 썸네일에 이미지 얹기 (ThumbDialog): '+ 이미지 추가'(여러 장) → ThumbImg{x,y(화면 비율), w(짧은 변 대비), a, bg}. 미리보기에서 이미지 가운데를 끌면 옮기기, 오른쪽 아래 모서리는 크기(가운데 기준), 빈 곳은 예전처럼 장면 위치. 목록에서 크기·투명도·'배경으로'(영상 장면 대신 화면 가득, 확대·위치 그대로)·빼기. 그리는 순서: 장면/배경 이미지 → 글자 뒤 어둡게 → 얹은 이미지 → 글자. 고른 이미지 테두리는 저장 그림에 안 들어감. 닫았다 열어도 이번 접속 동안 유지(last.imgs) (`test/thumbimg.mjs 영상 로고.png 사진.jpg 폴더`)
- 11/12 박자표 x/8 (3/8·5/8·6/8·7/8·9/8·12/8): Project.beatUnit(4|8). x/8은 BPM이 ♪ 기준(메트로놈 앱과 같게) — 마디 길이 공식은 그대로(beatsPerBar×60/bpm). 박자 고르면 손대지 않은 템포는 새 기준으로(App.meterBpm → analysis.pickEighthBpm: 감지 템포의 1·1.5·2·3·4배 중 타격음이 가장 잘 맞는 ♪ 격자, 비슷하면 느린 쪽). 템포 감지·악보별 템포의 마디 수 확인은 feltBpb(6/8→2). 1마디 자동 위치는 6/8 등에서 ♪3개 묶음(♩.)을 한 박으로(킥 격자·downbeatShift). 타임라인 묶음 눈금 진하게, 메트로놈 묶음 첫 박 중간 강세(click level 0/1/2), 악보 카드 '♩. = BPM÷3'(5/8·7/8은 ♪ =), 박 점 3개씩 띄움. ⅓·×3 버튼 (`test/meter.mjs 6/8영상 [악보] [스크린샷]`)
- 11/10 "영상을 바꿔도 예전 영상이 나옴" 수정 (클라우드): ① 프로젝트를 열면 파일을 차례로 내려받는데, 받는 사이 사용자가 새 파일로 바꾸면 받기가 끝난 예전 파일이 그 위에 다시 들어갔음 → localPick(직접 넣은 자리: cloudUpload 역할 이름 + 바꾸기 함수의 예전 이름)에 있으면 받지도 넣지도 않음, 지워진 예전 파일 받기 실패 안내도 안 띄움. ② 다른 컴퓨터·창에서 같은 이름으로 파일을 바꾸면 이 창은 바뀐 줄 몰라 예전 영상이 남고 예전 파일 목록을 들고 있었음 → syncRemoteFiles: 파일 경로가 바뀐 자리만 받아 replaceX로 교체, filesRef 최신화. 내려받기는 pullFiles로 분리. 시험: `test/samecloud.mjs a b` (python3 -m http.server 8765, 가짜 Firebase에 __fakeDlDelay·__fakeUpDelay 추가)
- 11/10 같은 이름 다른 내용 영상 바꾸기 점검(코드 수정 없음): 기준 영상(#f-video 같은 이름)·추가 영상 '바꾸기'·'영상 추가'로 같은 이름 다시 넣기 모두 미리보기(멈춤·재생)·PIP·PIP 끄기 후 영상 줄·추출 화면/소리까지 새 내용, 타임라인 조각·PIP 위치 유지. 클라우드는 내용 지문(크기+앞뒤 4MB SHA-256)으로 저장해 같은 이름이어도 새로 올라감 (`test/samename.mjs a폴더 b폴더` — clip.mp4 빨강/파랑, pip.mp4 초록/노랑을 ffmpeg로 만들어 씀)
- 11/7 기타 타브 악보(그 여름에 피어나 solo, Juniper Guitar Tab PDF)에서 마디줄 두 개를 놓쳐 4·5마디, 6·7마디가 한 마디로 읽히던 문제: 마디줄 바로 위에 H 글자·이음줄이 닿아 있으면 '오선 밖 반 칸 안 잉크 20%' 규칙에 걸려 탈락했음 → sheet.detectPage: 그 규칙에 걸려도 오선에서 위·아래로 이어진 잉크 길이가 0.45칸+2px 이하면 마디선 (음표 기둥은 쭉 이어짐). 다른 드럼 악보 시험 자료는 결과 동일. 점검용 window.__pveSheet(), `test/solosheet.mjs 악보 [영상]` (SYS=폴더 주면 줄별 그림에 마디선 표시)
- 11/6 추출 영상에서 PIP가 검은 상자로만 나오던 문제: PIP 영상을 파일에서 직접 못 풀면(아이폰 HEVC 등, 미리보기는 브라우저 재생기라 정상) ovDec가 없어 검게 그려졌음 → exporter.ovFrames가 미리보기용 PIP <video>를 그 시각으로 옮겨(seeked 기다림) 장면을 받음(느리지만 정확). 예비 방식(재생하며 받기)에서는 ovFollow로 PIP 영상도 같이 재생(예전엔 매 장면 위치만 옮겨 멈춰 보였음). 재현: PIP 영상을 webm으로 (`MP4BOX=… OUT=… node test/overlay.mjs main2.mp4 second.webm`)
- 11/6 PIP 영상 줄 (두 영상 동시 재생): Project.overlays(Overlay = Clip + box(비율별 PipPos) + sound). 왼쪽 '영상 추가' 목록의 'PIP로'/'PIP 끄기'(App.toggleOverlay: 영상 줄의 그 영상 조각들을 같은 시각 그대로 옮김, 다른 영상과 안 겹치면 재생 위치로) + '소리' 체크. 그리기 effects.drawOverlays(ovBox: 그 영상 비율, 기본 자리 오른쪽 아래쪽 · 둥근 모서리 흰 테두리 · 조각 페이드만큼 투명)를 영상 페이드 뒤·비네트 앞에. 미리보기: 조각별 전용 <video>(App.ovElsRef, makeAngleVideo, 원본과 같은 주소) → Transport.syncOv/follow로 시계 따라 재생, Preview pipNow가 PIP 영상 먼저(끌기·모서리 크기·더블클릭 기본 자리, 같은 영상 조각들 같이). 타임라인: 영상 줄 아래 'PIP' 줄(rowIds) — 누르기 고르기, 끌기 옮기기(박자 단위, Alt 자유), 양 끝 줄이기, 페이드 손잡이·칸('ov:'키), Delete, I 자르기. 추출: 조각별 디코더(ovDec)로 'ov:'+id 장면, 소리 켠 조각은 mixAudio에 (`test/overlay.mjs 영상1 영상2 [폴더]`, MP4BOX·OUT 주면 추출까지)
- 11/6 첫 녹음본을 끌면(타임라인 끌기·Alt+방향키·영상 끌 때 따라오기) 마디 눈금까지 같이 옮겨지던 것 → 녹음본 위치(recAt)만 바꿈, 마디 눈금은 영상 옮기기처럼 그대로. recPatch(마디 같이)는 자동 싱크(runSync)·싱크 미세 조정(nudgeSync)에만 남김 (`test/linkrec.mjs`)
- 11/4 녹음본 추가했는데 타임라인에 안 보이던 경우 수정: ① 영상 소리와 안 맞아 앞 녹음본 뒤에 붙으면 화면 밖(타임라인은 영상 넣을 때만 전체 보기 맞춤) → App.reveal → Timeline이 보이게 옮기고(전체 보기 중이면 다시 맞춤) 새 조각을 골라 둠 ② 조각을 모두 지운 추가 녹음본을 같은 파일로 다시 넣으면 replaceRec→addRec(restoring)이라 조각이 안 생겼음 → addRec(file, true, ensure) ③ 첫 녹음본을 지운 뒤(trims.rec 길이 0) 같은 이름으로 다시 넣으면 그대로 0 → loadRec에서 줄이기 초기화. 다른 녹음본과 50% 넘게 겹치면 알림 문구 (`test/addrecshow.mjs 영상 녹음본1 녹음본2`)
- 11/3 붙여넣은 녹음본(·모든 요소) 페이드 안 되던 문제: 붙여넣으면 여러 개 선택(msel) 상태라 누르기를 groupDrag가 먼저 가져가서 ① 한 번 눌러도 그 조각이 안 골라져 페이드 칸이 안 뜨고 ② 위쪽 모서리 페이드 손잡이를 끌면 조각이 옮겨졌음. 이제 페이드 손잡이 판정을 msel보다 먼저, 끌지 않고 놓으면 selectOne(그 요소 하나 고르기) (`test/pastefade.mjs 영상 녹음본`). 소리 쪽 페이드 예약은 원래 정상 (`test/fadeaudio.mjs`, `test/fade2.mjs`, `test/vidfade.mjs`, `test/fadehandle.mjs`)
- 11/3 미리보기 기본 = 효과 넣은 화면: 영상 줄·앵글 줄을 골라도 단독 보기로 바뀌지 않음 (App: pickTrack = 고른 줄, viewTrack = soloOn일 때만). 앵글이 있을 때 앵글 도구 막대에 '이 앵글만 보기' 토글 (`test/anglesolo.mjs 영상 앵글`)
- 11/3 영상 조각을 끌면 맞춰 둔 녹음본이 같이 이동 (Timeline.linkedRecs: 녹음본 조각마다 가장 많이 겹치는 영상 조각이 끈 조각이면 따라감 · App.onClipsRec로 한 번에 저장, 첫 녹음본은 recPatch라 마디 눈금도 같이). 녹음본을 끌면 녹음본만 (`test/linkrec.mjs 영상1 녹음본 영상2` — 앞쪽 빈 구간 자동 정리 때문에 위치는 상대값으로 비교)
- 11/3 재생 중 다른 영상 조각으로 넘어갈 때 미리보기 멈춤 수정 (transport.tick: 새 영상이 위치 찾는 중이면 다시 지정하지 않고 play()를 걸어 둠 · 위치 찾는 데 걸린 시간 __seekLat만큼 앞을 찾음, `test/switchplay.mjs 영상1 무거운영상2`)
- 11/3 추가한 영상 조각을 I로 자르면 뒤 조각이 첫 영상으로 바뀌던 버그 수정 (splitAtPlayhead가 src를 빠뜨렸음 · 이제 앞 조각=페이드 인/전환, 뒤 조각=페이드 아웃 이어받음, `test/splitsrc.mjs`)
- 영상 여러 개 이어 붙이기, 녹음본 메인 + 각 영상 소리 듣기
- 악보 여러 개 + 악보마다 BPM (템포 지도)
- 녹음본 여러 개, 녹음본 자르기(I)·조각 지우기
- 타임라인 네모 선택 · Ctrl/Cmd+클릭 다중 선택
- 앞쪽 빈 구간 자동 정리, 서서히 확대·자막 추가 위치 버그 수정
- 자막 위치 '이 자막만' 따로
- (10/24) 큰 영상 불러오기: 소리만 골라 읽음 → 1.7GB 2.9초→0.5초, 4GB 넘는 영상도 이제 분석됨 (예전엔 읽기 실패). 결과는 파일 전체 디코딩과 똑같음 (`test/audiofile.mjs 영상...`)
- (11/3) 다른 컴퓨터에서 연 프로젝트에 기준 영상을 직접 넣으면 새 프로젝트가 생기던 문제: '필요한 파일' 안내를 닫았거나(want=null) 이름이 다르면 loadVideo가 새 프로젝트를 만들고 설정을 초기화했음 → 프로젝트가 열려 있고 기준 영상이 아직 없거나 같은 이름이면 항상 그 프로젝트에 넣음(keep), 템포·싱크 다시 찾지 않음. 클라우드 내려받기 2번 재시도 + 실패 이유 표시, 4GB 이상 파일은 올리기 전에 안내(Storage 규칙 4GB 제한) (`test/reopen_missing.mjs`, CLOSE=1)
- (11/2) 자른 조각 사이 장면 전환: Clip.trIn {type, dur} = 바로 앞(맞닿은) 조각에서 이 조각으로 넘어갈 때 전환 (없으면 효과 탭 기본값, 'cut'이면 없음 · effects.clipTrOf). 타임라인 영상 줄 맞닿은 경계에 동그란 나비 버튼(전환 있으면 채움, 조각별로 정했으면 보라) → 누르면 ClipTrMenu(기본/바로/디졸브…/길이). 고른 조각 위쪽 '앞 조각과 전환' 칸도 같음
  - 같은 영상 파일 두 조각: 미리보기는 숨은 복사 영상(effects.peekOf)에서 재생 중이 아닌 쪽 장면을 꺼냄(1.5초 전부터 미리 위치 잡음). 추출은 기존 framesFrom 복사본으로 정확 (`test/cuttrans.mjs` 빨강→파랑 영상으로 확인)
- (10/31 밤) 기타 코드표 = 직접 만들기 (정해진 코드 목록은 사용자 요청으로 화면에서 뺌). Caption.chord = ChordData {name, frets[6줄, 6번줄부터: 1+ 프렛 · 0 O · -1 X · -2 표시 없음], base(시작 프렛), span(칸 수 4~6), barre(자동 바레 그리기 on/off)}. 코드표 패널(ChordPanel): '+ 새 코드표'(재생 위치, 다른 코드표 가운데면 그 코드표를 거기서 끊음) → 이름 입력, 지판 칸 눌러 점(다시 누르면 지움), 줄 왼쪽 O→X→없음, 시작 프렛 ±, 칸 수, 바레. '내 코드표'에 저장(localStorage pve.chordLib + 로그인 시 cloud pref 'chordLib')해 두고 눌러서 넣기
  - 위치·크기는 Project.chordPos(비율별, 모든 코드표 공통), 미리보기에서 끌기·네 모서리로 크기. 그리기 render.paintChord/chordGeom (가로 표, 위 = 1번줄)
  - 예전 목록(src/chordLegacy.ts)은 이미 넣은 {name, v}만 있는 코드표를 그리고, 고칠 때 editableOf로 점 데이터로 바꾸는 데만 씀
  - 패널 안 설명 문구는 사용자가 싫어함 (빼 달라고 함) — 조작 안내는 title 툴팁으로만
  - (`test/chords_ui.mjs`, `test/chords_check.mjs`=예전 목록 검사)
- (10/29) 연주 위치 네모 칸: 여유를 오선 한 칸의 0.6배로, 줄 아래 여백(inkExtent)은 1칸으로 → 손 순서 RL 글씨를 가리지 않고 감쌈 (`test/hlbox2.mjs`)
- (10/29) 추가 파일 바꾸기: 영상 추가·녹음본 추가·악보 추가·앵글 목록에 '바꾸기'(App.ReplaceBtn) + 같은 이름을 다시 넣으면 거절 대신 그 항목을 새 파일로 바꿈(replaceSource/replaceRec/replaceSheet/replaceAngle). 타임라인 설정 유지, 다른 이름이면 그 이름을 쓰던 조각·줄이기·페이드·싱크·전환점 키를 새 이름으로 (`test/replace.mjs`)
- (10/29) 악보 카드 높이: render.sheetMetrics가 줄 그림 전체 대신 inkExtent(오선에 붙은 잉크 + 바로 위·아래 글씨 한 줄, 멀리 떨어진 제목은 뺌)로 계산 → 첫 줄 제목 때문에 모든 줄 카드가 커지던 문제 해결
- (10/29) 악보 흰 여백 직접 자르기: CardLayout.cropT/cropB (비율별 카드 설정, 줄 그림 폭 대비). 미리보기 카드 위·아래 가운데 막대 끌기(위는 카드 위쪽이 따라오고 악보 줄은 제자리), 더블클릭하면 처음대로, 패널 '여백 처음대로'. 줄이기는 오선까지, 늘리기는 오선 3개 높이만큼 더 (render.cardMetrics) (`test/sheetcrop3.mjs`)
- (10/28 밤) 영상 조각별 페이드: Clip.fadeIn/fadeOut (화면은 검게 effects.drawClipFade · 소리는 transport에서 볼륨, 추출은 mixAudio). 타임라인 영상 조각 클릭 → 위쪽 페이드 칸 / 조각 위쪽 네모 끌기 (`test/clipfade_copy.mjs`)
- (10/28 밤) 타임라인 복사·붙여넣기: Ctrl/Cmd+C·V 또는 타임라인 위 '복사'·'붙여넣기' 버튼. 영상 조각·녹음본 조각·악보 조각·자막·확대 구간·펀치 지점. 재생 위치에 맨 앞 요소가 오고 간격 유지, 붙여넣은 것들이 골라진 상태가 됨. 클립보드는 Timeline.tsx 모듈 변수(창 안에서만). 인트로/엔딩 카드·앵글 전환점은 대상 아님
- (10/28 밤) 영상 회전(수평 맞추기): VideoXf.rot(도, ±20) · rotFill(빈 모서리 자동 확대, 기본 켜짐). 오른쪽 '영상 화면'에 슬라이더·±0.1 버튼, 슬라이더를 만지는 동안 미리보기에 수평 격자 (render.drawVideo)
- (10/28 밤) 이어 붙인 영상 사이 장면 전환: effects.clipTransitionAt — 맞닿은 두 조각 경계에 효과 탭 전역 장면 전환(trType·trDur) 적용, 앞 조각은 끝 장면·뒤 조각은 첫 장면에서 멈춘 채 섞임. 추출은 framesFrom(앞 조각 장면 복사본) 사용 (`test/cliptrans.mjs`, MP4BOX 환경변수로 mp4box 파일 지정)
  - 한계: 경계마다 따로 전환 종류를 고르는 기능은 없음(앵글 전환점만 개별 설정). 소리는 경계에서 섞이지 않음
- (10/28) 녹음본 조각별 페이드 인·아웃: Project.recFades (키 = trims와 같음 'rec'·'recx:…'). 타임라인 녹음본 조각 클릭 → 위쪽 '페이드 인/아웃' 칸, 또는 조각 위쪽 작은 네모 끌기. 재생(player)·추출(exporter.mixAudio) 모두 model.scheduleFade 사용 (`test/fade.mjs`, `test/recfade_ui.mjs`)
- (10/28) 이어 붙인 영상마다 크기·자르기 따로: 영상 줄에서 조각 클릭 → 오른쪽 '영상 화면'이 그 영상 대상 (예전엔 activeSource에 sources를 안 넘겨서 항상 첫 영상). 조각 밖이면 재생 위치를 조각 안으로 옮김
- (10/28) 악보 2부터 템포: 왼쪽 악보 목록에 '이 악보부터 템포' 칸 + '소리로 찾기'(analysis.estimateTempoRange로 그 악보 구간만 분석). 템포 바꾸면 이어 붙어 있던 뒤 악보들이 같이 밀리고 당겨짐 (`test/sheettempo.mjs`)
  - 알려진 한계: 처음 자동 감지는 녹음 전체로 템포를 찾아서, 곡 중간에 템포가 크게 바뀌면 첫 악보 템포가 틀릴 수 있음 (첫 악보용 '소리로 찾기'는 아직 없음)
- (10/25) 엔딩 카드 문구 여러 개: Fx.outro.pages (at = 카드 시작부터 초, 첫 문구는 title/sub). 효과 탭 '+ 문구 추가'(재생 위치가 카드 안이면 그 자리), 타임라인 자막 줄에서 경계선 끌기, 미리보기 더블클릭 → 그 문구 입력칸. 배경은 그대로·글자만 교차 페이드 (`test/outropages.mjs`)
- (10/24) PIP 작은 화면: 미리보기에서 끌어서 옮기기, 오른쪽 아래 분홍 손잡이로 크기, 더블클릭하면 기본 자리. 화면 비율별로 Project.pip에 저장 (`test/pipdrag.mjs`)
- (10/24) '앵글 영상이 재생 안 됨' 문의: 세로·4K 앵글 PIP 재생은 정상 확인 (`test/pipangle.mjs`). 사용자 쪽 원인(싱크 어긋남·HEVC·이어 붙인 구간) 답 대기 중
- (10/24) 프로젝트 창 '클라우드 사용량' → '이번 달 예상 요금' (보관 + 이 컴퓨터에서 내려받은 양, Storage 위치 선택: 미국 무료 한도 / 서울·도쿄). 실제 버킷은 video-edit-7816d.firebasestorage.app, 위치는 사용자 확인 필요 (`test/cost.mjs`)

## 진행 중 / 다음 할 일 후보
- **색감 문제**: 추출 영상이 PC와 아이폰(카톡 전송)에서 색이 다름. 추출 설정은 안 바뀜.
  원인 후보: 아이폰 HDR 원본, 결과 파일 색 정보(BT.601/미표기), 카톡 재압축.
  제안한 해결: 결과를 BT.709로 변환·표기(colr), HDR 원본 감지·안내/보정. 사용자 답 대기 중
  (비교한 것이 추출 mp4인지 미리보기인지, 아이폰 HDR 비디오 켜져 있는지)
- 예상 요금: 내려받은 양은 이 컴퓨터 것만 셈. 모든 선생님 합계가 필요하면 Firestore 카운터 + 규칙 수정 필요
- 예전부터 남은 것: Boy reels 5–6마디 끊김, 작은 악보 캡처 인식, 기타 타브 마디 번호 어긋남
- 기타 악보 화면(따라가기 보기)은 바꾸기 전에 반드시 사용자에게 보여주고 확인받기 (한 번 롤백한 적 있음)
