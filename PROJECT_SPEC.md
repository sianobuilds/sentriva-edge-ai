# SENTRIVA Edge AI

Industrial Collision Prediction & Safety Intelligence

산업용 카메라 내장형 충돌 예측 및 안전 분석 기술 검증 PoC

이 문서는 초기 개발 지시, 기존 프로젝트 재검증 지시 및 AI 데이터 자동화 요구사항을 기능별로 보존한다. 구현과 측정의 상태는 [PROGRESS.md](docs/PROGRESS.md)와 [TEST_REPORT.md](docs/TEST_REPORT.md)에서 관리한다.

## 1–3. 목적, 운영 형태, 기술 스택

- 공장과 물류창고의 Person/Forklift를 실제 영상으로 검출하고 추적한다. 지면 좌표, 미래 충돌 위험, 제한구역 침입, 두 측정선 간 과속을 판정하고 결과를 이벤트와 설정 포털에 연결한다.
- 일본과 글로벌 시장을 대상으로 하는 제품 출시 전 PoC다. 초기 PC/Linux 단일 채널과 최종 제조사 SDK 카메라 탑재형 C++ 엔진을 지원하도록 설계한다. 일본어 기본, 영어와 한국어를 추가한다.
- 대상 요구사양은 ARM CPU, 약 1.6 TOPS NPU, 가용 메모리 약 270 MB, 앱 저장공간 권장 60 MB, 경량 INT8 모델이다. 대상 수치와 현재 CPU 측정치를 구분한다.
- Python, PyTorch, ONNX, ONNX Runtime, OpenCV, NumPy, Albumentations를 데이터와 학습·평가에 사용한다. YOLOX-Nano를 우선 비교하며 라이선스 및 NPU 후보 제약에 따라 동급 경량 검출기를 채택할 수 있다.
- C++17, CMake, OpenCV, ONNX Runtime C++ API, Kalman, IoU, Homography와 JSON 구성으로 핵심 엔진을 구현한다.
- React, TypeScript, Vite, Tailwind CSS, Canvas, i18next, Recharts, Lucide로 포털을 구현한다. FastAPI, WebSocket, SQLite, FFmpeg, Docker와 Compose로 데모·배포 환경을 구성한다. 카메라 패키지의 범위는 C++ 실행 파일, 모델, 필요한 라이브러리와 리소스다. 외부 LLM API 의존성은 금지한다.

## 4. 저장소 구조와 산출물

- 루트에 `AGENTS.md`, `README.md`, `PROJECT_SPEC.md`, `CMakeLists.txt`, `docker-compose.yml`, `.env.example`, `.gitignore`를 둔다.
- `ai/`는 데이터셋, 설정, 학습, 증강, 평가, ONNX 변환, 양자화와 벤치마크를 분리한다. `models/`는 pretrained, checkpoints, fp32, int8, miniature와 registry로 구분한다.
- `edge-engine/`은 인터페이스, 추론, 추적, 보정, 충돌, 구역, 과속, 이벤트, 런타임, video/ONNX/event sink/vendor SDK 어댑터와 테스트를 분리한다.
- `backend/`는 app, api, services, database, schemas, tests를 구분한다. `frontend/`는 components, pages, features, hooks, stores, locales(`ja.json`, `en.json`, `ko.json`)와 public을 둔다.
- `demo/`에는 영상, 시나리오, 합성 시험, 카메라 보정을 둔다. `tests/`에 통합과 E2E를 둔다. `scripts/`, `deployment/`와 운영 문서를 제공한다.
- 문서는 Architecture, Model Card, Dataset Card, SDK Integration, Test Report, Deployment, 한국어·일본어 사용 설명서와 Progress를 포함한다. 데이터, 영상, 캐시, 체크포인트, 비밀키와 재배포 미확인 모델은 Git에서 제외한다.

## 5–6. 학습 데이터, 실제 추론, 평가 및 정밀도

- Class 0 Person은 다양한 작업 자세, 보호구, 원근과 가림을 포함한다. Class 1 Forklift는 전동과 일반 산업용 모델, 적재·공차, 앞·옆·뒤 방향, 원근과 가림을 포함한다. Truck/Car/Vehicle을 Forklift로 매핑하지 않는다.
- Roboflow Universe, Hugging Face, NVIDIA 합성 데이터, 사용 범위가 확인된 실사와 자체 제작 합성 영상에서 실제 바운딩박스 라벨을 찾는다. 출처, 원본 URL, 데이터·가중치 각각의 라이선스와 사용 범위, 클래스·이미지·라벨 수, 재배포 범위를 기록한다.
- 라벨 통합, 좌표 정규화, 손상 이미지·잘못된 라벨·중복 검사, 클래스 분포, 영상 프레임 추출을 구현한다. 동일 영상·세션 또는 연속 프레임이 train/validation/test에 흩어지지 않게 한다.
- 밝기와 대비, 모션 블러, 노이즈, 저조도, 부분 가림, 이미지 크기, 원근 왜곡 및 CCTV 압축 열화를 모델링한다.
- 경량 모델의 실험 우선 해상도는 416×416, 비교 해상도 320/640이다. Person과 Forklift를 학습하거나 검증 가능한 모델을 확보한다. 현재 하드웨어에서 CPU·MPS를 평가하며 승인 없이 유료 GPU를 사용하지 않는다.
- 입력은 MP4, 로컬 Webcam, RTSP, 이미지, 디오라마 영상이다. 실제 Letterbox, 좌표 복원, 클래스별 NMS를 거쳐 클래스, confidence, bbox, 프레임 인덱스, 타임스탬프와 지연을 제공한다.
- Precision, Recall, F1, AP50, mAP50–95, 클래스별 성능, confusion matrix, PR curve, FP/FN 사례를 측정한다. 85–90%는 검토 목표다.
- FP32 ONNX export, 검증, 학습 전용 INT8 calibration, static QDQ, 결과·파일 크기·지연·Peak RAM·정확도 변화 비교와 실패 원인을 기록한다. 범용 ONNX INT8과 NPU 전용 변환 및 실제 정밀도 상태는 별개로 추적한다.

## 7–8. C++ 영상 분석과 추적

- 인터페이스는 IVideoSource, IInferenceEngine, IObjectTracker, ICalibrationEngine, ICollisionPredictor, IZoneEvaluator, ISpeedEstimator, IEventSink, IConfigurationStore, IDeviceMonitor다.
- OpenCVVideoSource, ONNXInferenceEngine, LightweightObjectTracker, GroundPlaneCalibration, CollisionRiskEngine, PolygonZoneEngine, LineCrossingSpeedEngine, LocalEventSink와 테스트용 MockVendorSDKAdapter를 구현한다. 실제 카메라 SDK는 해당 입력·추론·이벤트·설정·장치 모니터 구현체를 교체할 수 있게 한다.
- Capture → Preprocessing → Detection → Tracking → Projection → Collision → Zone → Speed → State Machine → Output 순서다. 프레임 큐에 상한과 드롭 정책을 적용하고 queue depth와 drop을 제공한다.
- 추적은 Kalman prediction과 IoU·거리 association을 사용한다. 고유 ID, 중심·접지점, 지면 위치, 이동 궤적과 방향, vx/vy, 속도, age, last_seen, tracking_status를 제공한다. 짧은 가림을 유지하고 오래 누락된 ID를 종료하며 불안정한 추적은 위험 신뢰도를 낮춘다.

## 9–10. 공간 보정과 충돌 예측

- 영상의 기준점 4개 이상과 실제 평면 좌표 또는 측정 거리를 입력한다. 추가, 이동, 수정, 삭제, 행렬 계산·검증, 좌표 미리보기, 프로파일 저장 및 초기화를 지원한다.
- Homography 기반 지면 좌표를 사용한다. 사람은 박스 하단 중심점을 기본 접지점으로, 지게차에는 별도 보정 가능한 접지점을 사용한다. 보정이 없거나 실패한 경우 상대 좌표 모드로 전환하고 미터 및 실제 속도를 확정하지 않는다.
- Constant Velocity prediction, 상대 위치·속도, CPA 거리와 시각, safety envelope 최초 겹침 TTC, 예상 경로·지점을 구한다. CPA와 TTC는 다른 값이다.
- 예측 시간, 안전 거리, Warning·Critical 임계값, tracking confidence, enter/release 시간 설정을 제공한다. NORMAL, CAUTION, WARNING, CRITICAL, UNKNOWN 및 실제 근거를 표시한다. 정지, 평행, 멀어짐, 폐색, ID 교체, 보정 오류, 속도를 알 수 없는 경우를 시험한다. 위험 수준은 사고 확률이 아니다.

## 11–12. 다각형 구역과 두 측정선 과속 판정

- PEDESTRIAN_ZONE의 지게차 진입, FORKLIFT_ZONE의 사람 진입, LOADING_ZONE의 동시 존재를 독립 평가한다.
- Canvas에서 다각형 추가, 꼭짓점 클릭 및 드래그, 이름·종류·색·활성 상태, 삭제, 실행 취소, 저장, 다중 구역을 지원한다. 좌표를 정규화한다. 해상도/Letterbox에 맞게 좌표를 변환하고 최소 꼭짓점 수, 퇴화·자체 교차를 검증한다.
- A·B 선분, 실제 거리(m), 속도 제한(km/h), 허용 방향, 최소·최대 시간을 설정한다. 같은 지게차 ID가 두 선분을 지정 방향 순서로 지날 때 영상 타임스탬프 차이만으로 `거리 / 시간 × 3.6`을 계산한다.
- 반대 방향, 한 선 통과, 반복 통과, ID 변경, 타임스탬프 누락, 비정상 시간·보정 및 재생 속도 변경을 처리한다. 거리와 경로 조건이 확인되지 않은 측정은 추정으로 표기한다. 초과 시 FORKLIFT_OVERSPEED를 발생시킨다.

## 13. 이벤트 상태와 저장 데이터

- COLLISION_RISK, PEDESTRIAN_ZONE_INTRUSION, FORKLIFT_ZONE_INTRUSION, LOADING_ZONE_CONFLICT, FORKLIFT_OVERSPEED.
- IDLE, PENDING, ACTIVE, CLEARING, COOLDOWN 상태와 키(종류, 구역 또는 측정선, 추적 ID)를 관리한다. 이벤트 활성화, 감도·confidence·위험 임계값, enter/release/retrigger 시간, snapshot과 보존 기간을 설정한다.
- event ID, camera ID, type, severity, timestamp, start/end/duration, track IDs, zone ID, confidence, revisions, model version, snapshot, 세부 판정과 신호 상태를 남긴다. LocalEventSink 또는 Mock Adapter로 전달한다. 실물 경광등·스피커 제어는 제외한다.

## 14–23. 일본어 웹 설정 포털

- #0B111A 배경, #111B28 표면, #253447 경계, #24B8D3 강조, 정상 #2EBB85, 경고 #E9A83C, 위험 #EF5350, 본문 #F0F4F8, 보조 #91A1B5. Inter, Noto Sans JP/KR. 상단 브랜드, 연결 상태·언어·모델·런타임 상태, 탭 구성. 영상에 주 화면의 60–75%를 사용한다. 회원 가입 없이 시작하고 실제 데이터를 사용한다.
- **ライブモニタリング**. 샘플, MP4 업로드, 재생·일시정지·탐색, 로컬 Webcam과 관리 RTSP, 모델 및 FP32/INT8 전환, box/ID/confidence/trail/zone/line 표시. 실시간 이벤트, Person/Forklift 수, 활성 이벤트, 지연·processing FPS·source FPS·dropped frames·backend 지표를 영상 타임스탬프와 동기화한다.
- **衝突予測**. 실제 영상, 선택 가능한 Person/Forklift 페어, 경로 이력·예측 경로와 충돌 지점을 표시한다. 상대 속도, 최단 거리, CPA, TTC, 위험 근거와 최근 추이를 제공한다.
- **検知エリア設定**. Polygon editor, 목록, 유형·활성 상태·이벤트 상태·저장·초기화. 저장한 설정이 같은 영상의 C++ 판정을 바꾼다.
- **速度計測・キャリブレーション**. 기준점과 실공간 좌표, 검증 상태, A/B 측정선, 제한속도, 시작·종료 시각, 측정값과 과속 내역. 재시작 후 설정을 복구한다.
- **イベント設定**. 5개 규칙의 활성 상태, 감도, enter/release/cooldown 및 세부 값, 이력, 초기값 복원. 실제 엔진에 반영한다.
- **イベント履歴**. 발생 시각·종류·위험·카메라·대상·구역·스냅샷·지속·신호 상태를 표시한다. 상세 이미지와 박스·이동 경로, 규칙과 실측값, 모델, 발생/해제를 제공한다. 검색·필터·날짜 범위·CSV/JSON export, 합성 테스트 구분을 지원한다.
- **AIモデル性能評価**. 모델 architecture/version/input/params/class count/format/quantization/size/dataset/train status. 실제 FP32/INT8 size, mean/P50/P95, FPS, peak RAM, precision/recall/AP/mAP 및 delta를 제공한다. HW/OS/runtime/thread/source resolution/input/warmup/N을 기록한다. JSON 연동 및 새 벤치마크 실행, 크기·지연 분포·PR·클래스 AP·confusion·메모리 차트. 빈 지표는 미측정으로 표시한다.
- **デバイス管理**. OS, CPU architecture/usage, 시스템 메모리, process RSS, 모델 로드 상태, backend, app version, uptime, active channels. 대상 ARM/1.6 TOPS/270 MB/60 MB/1채널과 실측을 분리한다. 영상·추론·변환·이벤트·패키징·배포의 SDK 상태와 연결 상태, config export/import, 진단 로그, 모델 전환, 관리자 재시작을 제공한다.
- **展示会デモ**. Normal Operation, Collision Risk, Pedestrian Zone Intrusion, Forklift Zone Intrusion, Loading Zone Conflict, Overspeed, Miniature Diorama. 전체 화면, 반복, 위험 강조, 일본어 안내, 실제 발생한 시나리오 이벤트 목록, Reset Demo. 디오라마 실영상·전용 모델 미확보 상태에는 라벨이 분명한 합성 시험을 제공한다.

## 24. 실행 모드

- LIVE INFERENCE. 현재 영상과 모델의 실제 추론 및 분석.
- RECORDED INFERENCE REPLAY. 원본 영상과 사전 저장한 실제 추론 결과의 타임스탬프 동기화.
- SYNTHETIC SCENARIO TEST. 결정된 객체 궤적으로 C++ 규칙을 검사. 모든 페이지 상단과 저장 이벤트에서 모드를 구분한다.

## 25–26. DB 및 API 계약

- SQLite 테이블은 devices, video_sources, model_versions, datasets, inference_sessions, calibration_profiles, calibration_points, detection_zones, zone_vertices, measurement_lines, event_rules, event_records, event_objects, event_snapshots, benchmark_runs, benchmark_metrics, demo_scenarios, configuration_versions, system_logs다. 외래키, 인덱스, 타입, 시간, migrations, 세션 격리를 제공한다.
- 시스템 GET `/api/health`, `/api/system/status`, `/api/system/diagnostics`.
- 영상 GET `/api/videos`. POST `/api/videos/upload`, `/api/inference/start`, `/api/inference/stop`. GET `/api/inference/status`.
- 구역 GET/POST `/api/zones`; PUT/DELETE `/api/zones/:id`. 보정 GET/POST `/api/calibration`. POST `/api/calibration/validate`. 측정선 GET/POST `/api/speed/lines`. PUT `/api/speed/lines/:id`.
- 이벤트 GET `/api/event-rules`, `/api/events`, `/api/events/:id`, `/api/events/export`. PUT `/api/event-rules/:id`.
- 모델 GET `/api/models`, `/api/models/:id`, `/api/benchmarks`, `/api/benchmarks/:id`. POST `/api/models/activate`, `/api/benchmarks/run`.
- 시연 GET `/api/demo/scenarios`. POST `/api/demo/start`, `/api/demo/reset`. WebSocket `/ws/inference`, `/ws/events`, `/ws/system`. OpenAPI와 요청·응답 스키마, 오류 형식과 Content-Type 검증을 제공한다.

## 27–28. 제조사 SDK, 보안, 성능

- 필요한 SDK 자료는 지원 op와 NPU converter·calibration format, ARM toolchain/cross compilation, 카메라 API, pixel format과 PTS, shared memory, Event Signal API, 앱 lifecycle/packaging, 저장 예산, 설정·로그, 웹리소스 호스팅이다. VendorVideoSource/InferenceEngine/EventSink/ConfigurationStore/DeviceMonitor 구현 및 장비 시험 상태를 구분한다.
- 업로드 실제 파일 포맷·확장자·경로·용량·길이 검증, 입력 검증, Path Traversal, 관리자 보호, 공개 rate limiting, 단일 추론 동시 실행 제한, 업로드 자동 삭제, secret·로그 위생을 제공한다. 임의 RTSP/내부 네트워크/명령 실행을 공개 데모에서 허용하지 않는다. 관리 환경의 RTSP는 SSRF를 제한한다.
- 단일 활성 모델, 제한된 큐, 복사·지연·대역폭 관리, 인덱스, 장치 메모리 모니터링을 한다. 카메라용 앱과 서버·학습 환경의 자원 예산을 구분한다.

## 29–33. 테스트, 배포, 진행, 최종 보고

- Unit은 bbox/letterbox, track ID, Homography, PIP, zone/loading, CPA/TTC와 충돌 예외, 측정선·과속, enter/release/dedup을 포함한다.
- 통합은 실제 영상→AI→C++ 추적·위험→DB, 웹 구역과 규칙 변경의 효과, FP32/INT8 전환과 재시작 설정 복원을 시험한다. Playwright는 최초 진입, 샘플·실분석, 폴리곤 생성·수정, 속도, 이벤트 규칙·조회, 모델 평가, 언어, 전체 화면 전시 데모를 시험한다.
- 실제 검수 결과만 기록한다. 현장 사용은 별도 장비 검증과 안전성 평가가 필요하다.
- macOS 로컬, Linux 컨테이너, pin과 env, 실행/데모 초기화 스크립트, Compose를 제공한다. 상시 배포는 동일 Linux 환경의 C++ 및 ONNX 서비스를 요구한다. 임시 터널과 프론트엔드만 배포한 상태는 상시 배포 완료로 정의하지 않는다. 공개 접속은 라이브 또는 실제 replay다. 자격 증명·DNS·인프라가 있을 때 외부 실제 접속, 재생, API, 이벤트 및 새로고침을 시험한다. 유료 리소스와 비밀 공개에는 별도 승인이 필요하다.
- Phase 1 초기화·환경·문서·빌드 → 2 데이터·학습·변환·실추론 → 3 추적·보정·위험 → 4 일본어 포털·설정·저장 → 5 FP32/INT8·벤치 → 6 SDK 준비·전시 시나리오 → 7 통합/E2E → 8 문서와 잔여사항.
- 현재 폴더와 기존 정상 기능을 유지한다. 이름 변경, 가짜 검출·숫자·NPU·테스트, placeholder 완료 보고를 금지한다. 변경 후 빌드와 재시험, 단계별 Progress 기록, 기술 변경 이유와 미완성 항목을 남긴다.
- 최종 보고는 구현·미구현, 주요 파일, 모델과 데이터 출처, 실제 훈련·평가·두 정밀도 비교, C++/frontend/backend 실행, 자동화 테스트, 공개 URL 또는 준비 상태, 제조사 SDK 작업과 현장 검증을 포함한다.
- 기존 AGENTS/README/Progress/코드와 실제 실행 결과를 재검토하고 최초 요구사항과 비교한다. 우선 확인 대상은 두 클래스 실추론, C++ 추적·위험 연동, 웹 설정의 판정 반영, FP32/INT8 실측, 일본어 페이지, DB, 전시 fullscreen, 로컬과 장기 배포다.

## 34. 사용자 개입 없는 AI 파이프라인

1. Hugging Face, Roboflow, Kaggle, GitHub, NVIDIA, Open Images, COCO에서 Forklift Object Detection, Warehouse Safety, Forklift and Pedestrian, Industrial Worker, Factory CCTV, Warehouse Collision, Industrial Vehicle, Miniature Forklift, Synthetic Warehouse Operations 데이터를 조사한다. 실제 BBox, 접근 방식, 클래스, 라이선스를 검증하고 무인증 배포를 우선한다.
2. `download_datasets.py`, `verify_datasets.py`, `merge_datasets.py`, `prepare_dataset.py`, `train_model.py`, `evaluate_model.py`, `export_onnx.py`, `quantize_int8.py`, `benchmark_models.py`, `run_ai_pipeline.py`를 작성·실행한다. URL, progress, resume, retry, 추출, integrity, 손상과 중복, version, disk, 결과 로그를 포함한다.
3. 초기 목표는 전체 5,000–10,000장, 사람 3,000+, 지게차 2,000+, 동시 등장 1,000+다. 현실적인 추가 자료로 최대 약 20,000장을 고려한다. 중복으로 수량을 채우지 않는다.
4. 실제 창고, 생산라인, 실내/외 하역, 고정 CCTV, 고각, 원거리, 가림, 저조도, 교차, 적재·이동을 포함한다. 디오라마 별도 관리.
5. YOLO, COCO JSON, Pascal VOC XML 통합. 자동 pseudo labels를 지원할 경우 confidence와 검수 상태를 기록한다. 일반 차량으로 Forklift 라벨을 대체하지 않는다.
6. 70/15/15 분할, 소스 영상/촬영 세션 단위 그룹화 및 유사 이미지 누수 검증. Dataset config, 클래스·박스·해상도 분포, split manifest, metadata와 license report.
7. Apple Silicon/MPS/CUDA, CPU·RAM·disk를 탐지하고 자동 설정한다. 초기 30, 최대 100 epochs, 해상도 416 우선, 자동 batch, early stopping, best checkpoint, seed, LR schedule과 resume. 작은 학습 후 본 학습. CPU 환경에서는 작게 시작하거나 검증된 모델을 사용한다.
8. 사전 가중치 → 전처리 → fine-tuning → validation/test → checkpoint → FP32 → checker → calibration → INT8 → 실추론 → 비교 → C++ → 웹 등록 → 실영상 확인. QDQ와 실제 CPU 정밀도 및 vendor 변환은 각각 기록한다.
9. metrics.json, benchmark_fp32.json, benchmark_int8.json, confusion_matrix.png, precision_recall_curve.png, training_loss.png, validation_loss.png, class_distribution.png, detection_samples.jpg, quantization_report.json을 실제 값으로 생성하고 포털에 연결한다.
10. 저작권과 재배포 확인 후 정상 지게차·동시 등장·교차·구역 진입·하역·측정 가능 영상 확보. 실 위험 영상이 없으면 분명히 표기한 적법 합성/자체 테스트를 사용한다. 실제 여부·출처·공개 허용 범위를 기록한다.
11. 기본 `python scripts/run_ai_pipeline.py`, `--quick`, `--full`, `--resume`, `--benchmark-only`를 제공한다. 준비·다운로드·설치·실행 작업을 에이전트가 수행한다.
12. `data/raw`, `processed`, `annotations`, `train`, `validation`, `test`, `calibration`, `miniature`, `metadata` 및 `models/pretrained`, `checkpoints`, `fp32`, `int8`, `miniature`, `reports/training`, `evaluation`, `quantization`, `benchmarks`를 관리한다. 큰 데이터와 비공개 모델은 Git 제외.
13. 실제 다운로드와 무결성 검사, 학습 또는 검증된 모형 실추론, 대체 소스 탐색, 오류 자동 해결, 모드 구분, 웹 연동과 검증을 끝까지 수행한다. 무단 접근, 라이선스 위반, 유료 서비스 결제 및 임의 지표를 금지한다.
