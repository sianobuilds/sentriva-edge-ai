export type Point = [number, number]
export type Box = [number, number, number, number]
export type Mode = 'LIVE INFERENCE' | 'RECORDED INFERENCE REPLAY' | 'SYNTHETIC SCENARIO TEST'
export type Severity = 'NORMAL' | 'CAUTION' | 'WARNING' | 'CRITICAL' | 'UNKNOWN'
export const eventTypes = ['COLLISION_RISK', 'PEDESTRIAN_ZONE_INTRUSION', 'FORKLIFT_ZONE_INTRUSION', 'LOADING_ZONE_CONFLICT', 'FORKLIFT_OVERSPEED'] as const
export type EventType = typeof eventTypes[number]
export type ZoneType = 'PEDESTRIAN_ZONE' | 'FORKLIFT_ZONE' | 'LOADING_ZONE'
export interface Zone {id: string; name: string; type: ZoneType; color: string; enabled: boolean; vertices: Point[]}
export interface SpeedLine {id: string; name: string; a: Point[]; b: Point[]; distance: number; limit: number; direction: 'A_TO_B' | 'B_TO_A' | 'BOTH'; min_time: number; max_time: number; verified: boolean; enabled: boolean}
export interface CalibrationPoint {image: Point; world: Point}
export interface Rule {alert_grade?: 'CAUTION' | 'WARNING' | 'CRITICAL'; enabled: boolean; sensitivity: number; confidence: number; enter: number; release: number; cooldown: number; risk_threshold: 'CAUTION' | 'WARNING' | 'CRITICAL'; snapshot: boolean; retention_days: number}
export interface CollisionConfig {horizon: number; safe_distance: number; relative_envelope: number; warning_time: number; critical_time: number; tracking_threshold: number}
export interface Config {
  revision: number; source_scope: string; detector_threshold: number; forklift_anchor: Point; collision: CollisionConfig
  zones: Zone[]; lines: SpeedLine[]; calibration: CalibrationPoint[]; rules: Record<EventType, Rule>
}
export interface VideoSource {id: string; name: string; kind: string; available: boolean; live_available?: boolean; url?: string; replay_url?: string | null; duration?: number; source?: string; credit?: string; usage_notice?: string; license?: string; replay_available?: boolean}
export interface Track {track_id: number; class_id: number; class_name: string; bbox: Box; image_position: Point; ground_position: Point | null; trail: Point[]; confidence: number; stability: number; tracking_status: string}
export interface Pair {person: number; forklift: number; risk: Severity; distance: number | null; cpa_distance: number | null; cpa_time: number | null; ttc: number | null; relative_velocity: Point; unit: 'm' | 'relative'; reason: string; collision_image: Point | null; person_future_image: Point | null; forklift_future_image: Point | null; confidence: number}
export interface SpeedReading {track_id: number; line_id: string; direction: string; start_time: number; end_time: number; kmh: number; limit: number; verified: boolean}
export interface Calibration {valid: boolean; rms: number | null; reason: string; matrix?: number[][]}
export interface EventRecord {
  run_id: string
  id: string; recorded_at: string; type: EventType; severity: Severity; track_ids: number[]; mode: Mode; end_time: number | null; start_time: number; duration: number | null; zone_id: string
  state: string; camera_id: string; confidence: number; snapshot_path?: string | null; signal_status: string; test_data: boolean; rule_version: number; model_version: string | null
  objects?: Track[]; details: Record<string, unknown>
}
export interface Frame {
  run_id: string; frame_index: number; timestamp: number; width: number; height: number; jpeg?: string;
  mode: Mode; model_id: string | null; source_id: string; tracks: Track[]; pairs: Pair[]; speed: SpeedReading[];
  active_events: number; events: EventRecord[]; revision: number; calibration: Calibration;
  inference_ms: number | null; processing_fps: number | null; video_fps: number | null;
  dropped_frames: number; backend: string; queue_depth: number; drop_policy: string; timestamp_source: string
}
export interface Status {state: string; mode: Mode | null; source_id: string | null; model_id: string | null; run_id: string | null; model_version?: string | null; error?: string}
export interface Model {id: string; version: string; architecture: string; input: number[]; parameters: number; class_count: number; classes: string[]; format: string; quantization: string; size_bytes: number | null; installed: boolean; dataset: string; epoch: number; training_status: string}
export interface EvalClass {precision: number; recall: number; f1: number; ap50: number; map50_95: number; support: number; curve: {precision: number; recall: number}[]}
export interface Evaluation {dataset: string; split: string; images: number; accuracy_delta: number | null; models: Record<string, EvalClass & {classes: Record<string, EvalClass>; confusion_matrix: number[][]; confusion_labels: string[]}>}
export interface ModelIndex {active: string; items: Model[]; reports: {label:string; url:string}[]; evaluation: Evaluation | null; quantization: {cpu_executed_ops?: Record<string,number>; calibration_samples: number} | null}
export interface Benchmark {
  id: string; model: string; size_bytes: number; mean_ms: number; p50_ms: number; p95_ms: number; inference_fps: number; peak_rss_bytes: number; latency_ms: number[]; rss_bytes: number[]
  samples: number; warmup: number; threads: number; os: string; arch: string; cpu_name: string; runtime: string; input: number[]; source_resolutions: string[]; scope: string
}
export interface BenchIndex {items: Benchmark[]; state: string}
export interface SystemStatus {
  version: string; os: string; architecture: string; cpu_percent: number; memory_total_bytes: number; memory_used_bytes: number; rss_bytes: number;
  native_process: {rss_bytes: number; pid: number} | null; uptime_seconds: number; channels: number; model_loaded: boolean; backend: string | null; device: string; sdk: string
  target: {architecture: string; npu_tops: number; memory_mb: number; storage_mb: number; channels: number}
}
export interface Scenario {id: string; name: string; type: Mode}
