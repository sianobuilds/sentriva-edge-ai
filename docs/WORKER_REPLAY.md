# Cloudflare Workers Free 리플레이

공개 주소에서 영상과 설정 프리뷰를 체험할 수 있다. [SENTRIVA Edge AI 리플레이](https://sentriva-edge-ai-replay.siano-builds.workers.dev)

공개 포트폴리오는 Cloudflare Workers Static Assets로 호스팅된다. 생성된 번들과 검수한 영상은 Cloudflare에 저장되며 로컬 Mac과 독립적으로 제공된다. API, SQLite, WebSocket, Containers 및 NPU를 실행하지 않는 배포 프로필이다. 정적 자산 요청은 무료 대상이며 Worker 버전당 파일 20,000개, 개별 파일 25 MiB의 Workers Free 제한을 적용한다. [Workers 요금](https://developers.cloudflare.com/workers/platform/pricing/), [정적 자산 제한](https://developers.cloudflare.com/workers/platform/limits/#static-assets)

| 화면 | 공개판에서 동작하는 기능 |
|---|---|
| ライブモニタリング | 기록된 FP32 검출 리플레이, 재생, 일시정지, 탐색, 전체 화면, 박스·ID·신뢰도·궤적·구역 표시 전환 |
| 検知エリア設定 | 미디어 위 꼭짓점 추가·드래그, 명칭·색상 수정, 한 개 다각형 저장 및 초기화, 리플레이 화면에 표시 |
| AIモデル性能評価 | Person과 Forklift의 FP32/INT8 클래스별 실측 평가, 파일 크기와 CPU 지연 조회 |

일본어가 기본이며 영어와 한국어로 전환할 수 있다. 오버레이와 구역을 해당 브라우저의 로컬 저장소에 저장한다. 구역 변경은 이미 기록된 추론과 위험 판정에 영향을 주지 않는다. 라이브 카메라, 업로드, 충돌/과속 재계산, 이벤트 저장, 장치 제어 및 모델 전환은 기존 로컬 포털에서 검증한다.

## 영상 및 기록의 공개 범위

DVIDS 자료 `946396`은 미국 Public Domain으로 표시되어 있다. DVIDS는 상업적 이용을 허용하며 비보증 문구 표시와 군 식별 표식 가림을 요청한다. 촬영된 사람의 초상·사생활 권리는 별도로 적용된다. 공개판은 원본 1920×1080 해상도를 유지하고, 검수한 키프레임을 보간하여 작업자의 얼굴과 헬멧 식별 표식이 있는 영역만 흐리게 처리한다. 음성과 원본 파일 메타데이터를 제거했고, 출처와 비보증 문구를 리플레이 화면에 표시한다. 원본 및 공개 가공 영상은 저장소 커밋에서 제외한다. [DVIDS 영상과 저작권 표기](https://www.dvidshub.net/video/946396/logistics-forklift-operations), [DVIDS 공개 사용 고지](https://www.dvidshub.net/about/copyright)

선택적 비식별 영역은 SHA-256으로 고정한 원본 영상에만 적용한다. 빌드는 원본과 공개 영상의 해상도, 1,464개 프레임, 프레임별 PTS를 검증한다. 가공으로 프레임을 자르거나 이동하지 않아 기존 244개 검출 기록의 박스, ID, 신뢰도 및 영상 타임스탬프를 그대로 사용한다. [비식별 키프레임](../deployment/cloudflare/logistics-redactions.json)

추론 결과는 이 프로젝트가 위 영상의 해시를 확인한 후 기존 C++ 엔진으로 기록한 수치다. 공개 JSON에서 직접 식별자, 원본 이미지, 개인정보, 학습 파일명, 네이티브 이벤트와 모델 바이너리를 제외한다. 객체 ID는 영상 내 추적 순번이다. 모델 가중치 재배포 조건은 별도로 검토 중이다. [TorchVision 가중치 안내](https://docs.pytorch.org/vision/master/models.html#general-information-on-pre-trained-weights)

## 재현 및 배포

```bash
bash scripts/build_worker_replay.sh
npm --prefix deployment/cloudflare ci --no-audit --no-fund
npm --prefix deployment/cloudflare exec -- wrangler deploy --config deployment/cloudflare/wrangler.replay.jsonc --dry-run
npm --prefix deployment/cloudflare exec -- wrangler deploy --config deployment/cloudflare/wrangler.replay.jsonc
SENTRIVA_REPLAY_URL=https://YOUR_WORKER.workers.dev PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright" npm --prefix frontend exec -- playwright test --config frontend/playwright.replay.config.ts
```

공개판은 별도의 `sentriva-edge-ai-replay` Worker를 사용한다. 원본 미디어를 검사하고 가공된 배포물을 `deployment/cloudflare/site/`에 생성한다. 게시 이후 외부 HTTPS 주소에 대해 영상 재생과 탐색, 두 클래스의 검출 오버레이, 언어·페이지 이동, 새로고침 후 설정 복원을 검사한다. 기존 9탭 포털과 Container 구성은 로컬 및 전체 서버 배포용으로 유지한다.

1080p 공개 배포 `5dd60869-1ae1-45ad-8693-b0faaa8e3d1a`는 로그인하지 않은 외부 HTTPS 접속으로 Chromium 테스트 2개를 모두 통과했다. 브라우저가 디코딩한 해상도, 탐색 시점의 박스·추적 ID·신뢰도, 구역 저장 후 새로고침 및 언어 전환을 확인했다. HTTPS로 받은 WebM은 로컬 검수본과 일치했다.
