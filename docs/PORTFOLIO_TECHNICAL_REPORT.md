# SENTRIVA Edge AI 기술 보고서

SENTRIVA Edge AI는 산업 현장의 작업자와 지게차를 검출하고 추적해 충돌 위험, 제한 구역 진입, 과속을 검토하는 기술 검증 PoC다. 로컬 포털은 한국어·일본어·영어를 지원한다. 공개 포트폴리오는 기존 CPU 추론 기록을 재생하고 브라우저에서 설정 가능한 Analytics Replay를 제공한다.

## 모델 평가

기존 SSDLite MobileNetV3 Large 10 Epoch 모델의 FP32와 INT8 QDQ ONNX로 데이터셋 `9e09e187934e4f37`의 홀드아웃 이미지 213장을 재추론했다. 2026-12-17 재평가에서 두 모델의 클래스 지표가 기존 평가와 일치했다. 재학습은 수행하지 않았다. Precision과 Recall은 검출 점수 0.35 및 IoU 0.50에서 산출했다. AP는 101점 보간과 이미지당 최대 검출 100개를 적용했다. 클래스별 AP50–95는 IoU 0.50~0.95에서의 평균 AP다.

| 모델 | 클래스 | 정답 객체 | Precision | Recall | AP50 | AP50–95 |
|---|---|---:|---:|---:|---:|---:|
| FP32 | Person | 422 | 96.02% | 51.42% | 61.55% | 38.89% |
| FP32 | Forklift | 114 | 81.37% | 72.81% | 79.96% | 45.70% |
| INT8 QDQ | Person | 422 | 96.89% | 51.66% | 60.74% | 38.43% |
| INT8 QDQ | Forklift | 114 | 78.70% | 74.56% | 80.26% | 44.71% |

| 비교 항목 | FP32 | INT8 QDQ |
|---|---:|---:|
| 파일 크기 | 8,963,250 B | 2,979,273 B |
| AP50 두 클래스 평균 | 70.75% | 70.50% |
| mAP50–95 두 클래스 평균 | 42.30% | 41.57% |
| ORT CPU 평균 / P50 / P95 지연 | 11.11 / 11.07 / 12.37 ms | 26.43 / 26.18 / 28.49 ms |
| 네이티브 분석 처리량 | 14.79 FPS | 11.15 FPS |
| 네이티브 프로세스 Peak RSS 표본 최대값 | 192.87 MB | 211.68 MB |

그래프 지연은 Intel x86-64 macOS, ONNX Runtime CPU, 스레드 2개, 320×320 입력, 워밍업 12회와 입력 64개를 사용한 포털 벤치마크다. 네이티브 처리량과 RSS에는 동일한 실영상의 FFmpeg 디코딩, 검출, 추적과 규칙 판정이 포함된다. 네이티브 벤치마크는 재생 속도 대기와 JPEG 생성을 끄고 실시했다. INT8은 파일 크기를 66.76% 줄였고 이 CPU에서는 두 성능 시험 모두 FP32보다 느렸다. Person Recall이 약 52%인 현재 결과는 작업자 누락을 허용할 수 없는 현장에 적용하기 전에 추가 개선과 검증이 필요함을 보여준다. [클래스별 평가 JSON](../reports/evaluation/release_metrics.json), [FP32 벤치마크](../reports/benchmarks/release/benchmark_fp32.json), [INT8 벤치마크](../reports/benchmarks/release/benchmark_int8.json), [네이티브 CPU 벤치마크](../reports/benchmarks/native_cpu.json)

## 양자화

학습 분할의 이미지 64장으로 정적 QDQ 보정을 수행했다. 활성값과 가중치는 signed INT8을 사용한다. 프로파일에서 `QLinearConv` 53개, `Conv` 45개와 `QLinearSoftmax` 1개를 관측했다. INT32 bias 오버플로가 가능한 convolution 3개는 실수 연산으로 남겼다. `FP32 → INT8 QDQ` 변환과 CPU 실행을 검증했다. 제조사 NPU 변환, 지원 연산 목록, NPU별 추론 지연 및 정확도는 SDK와 실장 장비 확보 후 검증한다. [양자화 JSON](../reports/quantization/quantization_report.json), [모델 카드](MODEL_CARD.md), [데이터셋 카드](DATASET_CARD.md)

## C++ 분석 엔진과 SDK 연동

```mermaid
flowchart LR
    V[FFmpeg 또는 OpenCV 입력] --> I[ONNX Runtime CPU 검출]
    I --> T[Kalman 및 IoU 추적]
    T --> H[접지점 및 Homography]
    H --> R[CPA·TTC / 다각형 / 속도 측정선]
    R --> E[이벤트 상태 머신]
    E --> S[LocalEventSink]
    S --> A[FastAPI SQLite 및 WebSocket]
    A --> W[설정 포털]
```

C++17 분석기는 입력 프레임의 PTS를 유지한다. 검출 결과를 예측 상태 및 IoU·거리로 연결하고, 확보된 카메라 보정값이 있을 때 접지점을 지면 좌표로 투영한다. 충돌 판정은 상대 속도와 안전영역을 사용해 최근접 시각과 최초 안전영역 중첩 시각을 구분한다. 과속은 동일 추적 ID가 측정선 두 개를 통과한 시간 차로 산출한다. 이벤트 상태 머신이 지속 확인, 해제 확인, 재경보 간격을 처리한다. 로컬 기준 구현에서는 FastAPI가 네이티브 실행 파일을 관리하고 SQLite 및 포털 WebSocket에 결과를 전달한다. [아키텍처](ARCHITECTURE.md), [C++ 인터페이스](../edge-engine/include/sentriva.hpp)

제조사 SDK 어댑터 교체 지점은 영상 입력, 추론, 이벤트 출력, 설정 저장, 장치 상태다. 실제 통합에는 ARM ABI·툴체인과 sysroot, 영상 포맷·버퍼 생명주기·캡처 PTS, 변환기 및 지원 연산, 이벤트 ACK와 지연, 설치 및 재시작 규격이 필요하다. 이후 실설비에서 보정 오차, 추적 안정성, 누락/오경보, 신호 전달, 270 MB 메모리 및 60 MB 저장공간 목표를 측정해야 한다. [SDK 연동 체크리스트](SDK_INTEGRATION.md)

## 공개 데모 검수 범위

공개판은 원본 영상으로 생성한 244개 FP32 추론 프레임과 기존 C++ 엔진에서 동일 영상에 실행한 244개 INT8 결과를 영상 시각에 맞춰 재생한다. 여기에 Browser TypeScript 참조 분석기를 연결해 CPA/TTC, 상대 좌표 위험, 세 구역 유형, Homography, 두 측정선 속도, 다섯 이벤트 상태 머신을 적용한다. 여섯 C++ fixture 시나리오와 INT8 영상 프레임에서 native C++ 출력과 매 프레임 비교했다. 브라우저가 기록을 변경하지는 않는다. 설정과 재계산 이벤트는 접속 브라우저에만 저장된다. 실시간 추론, 원격 이벤트 DB, 카메라 연결 및 NPU 실행은 공개판 범위에 포함하지 않는다. [기술 구현과 화면 캡처](../screenshots/README.md), [Workers 배포·공개판 지원 범위](WORKER_REPLAY.md), [전체 기능 검수](RELEASE_CHECKLIST.md)
