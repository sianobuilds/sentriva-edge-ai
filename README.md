# SENTRIVA Edge AI

Industrial Collision Prediction & Safety Intelligence

SENTRIVA는 실제 영상에서 작업자와 지게차를 검출하고, C++ 분석 엔진에서 추적·충돌 예측·구역 침입·두 측정선 과속을 판정하는 PoC다. 일본어 포털에서 영상을 보고 설정과 SQLite 이벤트를 관리한다. 영어와 한국어를 선택할 수 있다.

## 로컬 실행

```bash
bash scripts/run_local.sh
```

기본 주소는 `http://127.0.0.1:8765`다. 로컬 스크립트가 필요한 빌드, 모델, 실제 샘플과 기록 리플레이를 준비한다. Intel Mac에서 OpenCV 4.10.0, FFmpeg 7.1.3, ONNX Runtime 1.18.1, Python 3.9.6, Node 24로 실행했다. Apple Silicon 및 Linux의 실제 실행 검증 상태는 시험 보고서에 별도로 기록한다.

첫 화면에서 **解析開始**를 누르면 DVIDS 실제 작업 영상을 분석한다. **記録済み推論リプレイ**는 사전 생성된 실제 추론 기록을 원본과 재생한다. **展示会デモ**는 결정론적 궤적의 **合成シナリオ試験**을 실행한다. 실시간 분석과 리플레이, 합성 이벤트의 출처를 화면에 표시한다.

## 재현

```bash
.venv/bin/python scripts/run_ai_pipeline.py --quick --epochs 10
.venv/bin/python scripts/run_ai_pipeline.py --resume --quick --epochs 10
.venv/bin/python scripts/run_ai_pipeline.py --benchmark-only
.venv/bin/ctest --test-dir build --output-on-failure
.venv/bin/python -m pytest -q tests/integration
PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright" npm --prefix frontend run test:e2e
```

`--full`은 NVIDIA 색상 영상의 주석이 있는 부분집합을 포함하고 기본 30에폭을 적용한다. 파라미터와 학습 데이터 구성이 같아야 체크포인트를 재개한다. Android, 카메라 제조사 SDK, NPU 변환 및 ARM 장비의 성능은 후속 검증 항목이다.

Playwright는 기본 포트 8766에서 임시 SQLite와 벤치마크 출력 경로를 사용한다. 테스트에서 생성한 측정값은 `.cache/portal-tests-*`에 저장된다. `SENTRIVA_TEST_URL`을 지정하면 해당 테스트 서버를 사용한다.

## 자료

- [프로젝트 요구사항](PROJECT_SPEC.md), [진행 상태](docs/PROGRESS.md), [실행 및 시험 결과](docs/TEST_REPORT.md)
- [기능별 검수](docs/RELEASE_CHECKLIST.md), [일본어 화면 캡처](screenshots/README.md)
- [포트폴리오 기술 보고서](docs/PORTFOLIO_TECHNICAL_REPORT.md), [공개 리플레이](https://sentriva-edge-ai-replay.siano-builds.workers.dev), [공개판 배포 및 영상 출처](docs/WORKER_REPLAY.md)
- [구조](docs/ARCHITECTURE.md), [모델 카드](docs/MODEL_CARD.md), [데이터셋 카드](docs/DATASET_CARD.md)
- [배포](docs/DEPLOYMENT.md), [제조사 SDK](docs/SDK_INTEGRATION.md), [한국어 매뉴얼](docs/USER_MANUAL_KO.md), [日本語マニュアル](docs/USER_MANUAL_JA.md)

외부 배포용 Linux Docker/Compose와 TLS 역방향 프록시 구성을 포함한다. Cloudflare 공개판은 기록된 CPU 추론을 브라우저에서 재생한다. 실제 현장에서는 별도 장비 검증과 안전성 평가가 필요하다.
