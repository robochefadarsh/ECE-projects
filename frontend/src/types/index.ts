export type SecurityState = 'SAFE' | 'WARNING' | 'DANGER' | 'SENSOR_ERROR' | 'DISCONNECTED';

export type ComponentStatus = 'CONNECTED' | 'DISCONNECTED' | 'INITIALIZING' | 'ERROR' | 'UNKNOWN';

export type OperatingMode = 'REAL' | 'DEMO';

export type EventSource = 'HARDWARE' | 'SIMULATED_SERIAL' | 'DEMO';

export type PageId =
  | 'dashboard'
  | 'surveillance'
  | 'identities'
  | 'visitors'
  | 'events'
  | 'analytics'
  | 'diagnostics'
  | 'settings';

export type IdentityStatus = 'ACTIVE' | 'DISABLED' | 'PENDING_NAME';
export type VisitorCategory = 'AUTHORISED' | 'UNRECOGNISED';
export type ReviewStatus = 'AUTO_LOGGED' | 'PENDING_REVIEW' | 'REVIEWED';
export type VisitorEventSource = 'REAL_CAMERA' | 'MANUAL_TEST' | 'DEMO';

export interface TelemetryPacket {
  device: string;
  distance_cm: number | null;
  state: SecurityState;
  alarm: boolean;
  event_count: number | null;
  sensor_valid: boolean;
  firmware_version: string | null;
  lcd_status: string | null;
  buzzer_status: string | null;
  uptime_seconds: number | null;
  source: EventSource;
  raw_frame: string | null;
  timestamp: string;
  stale: boolean;
}

export interface HistoryPoint {
  time: string;
  timestamp: string;
  distance_cm: number | null;
  state: SecurityState;
  alarm: boolean;
  sensor_valid: boolean;
}

export interface ThresholdSettings {
  warning_cm: number;
  danger_cm: number;
  hysteresis_cm: number;
  applied_to_hardware: boolean;
}

export interface CameraSettings {
  base_url: string;
  stream_url: string;
  capture_url: string;
  status_url: string;
  camera_module: string;
  refresh_interval_ms: number;
  auto_reconnect: boolean;
  fit_mode: 'contain' | 'cover';
}

export interface ConnectionSettings {
  serial_port: string;
  baud_rate: number;
  reconnect_interval_s: number;
  stale_timeout_s: number;
  auto_connect_serial: boolean;
}

export interface DashboardSettings {
  time_format: '12h' | '24h';
  notifications_enabled: boolean;
  sound_alerts_enabled: boolean;
  event_retention_limit: number;
  compact_tables: boolean;
}

export interface FaceRecognitionSettings {
  similarity_threshold: number;
  ambiguity_margin: number;
  min_det_confidence: number;
  min_face_size_px: number;
  min_blur_variance: number;
  visit_cooldown_seconds: number;
  process_interval_ms: number;
  save_authorised_snapshots: boolean;
  save_unrecognised_snapshots: boolean;
  snapshot_retention_days: number;
  event_retention_days: number;
  stream_mode: 'auto' | 'mjpeg' | 'capture';
}

export interface SystemSettings {
  thresholds: ThresholdSettings;
  camera: CameraSettings;
  connection: ConnectionSettings;
  dashboard: DashboardSettings;
  face_recognition: FaceRecognitionSettings;
}

export interface CameraStatus {
  status: ComponentStatus;
  wifi_status: ComponentStatus;
  configured: boolean;
  configured_ip: string | null;
  camera_module: string;
  base_url: string;
  stream_url: string;
  capture_url: string;
  status_url: string;
  refresh_interval_ms: number;
  auto_reconnect: boolean;
  fit_mode: 'contain' | 'cover';
  last_successful_connection: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  metadata: Record<string, unknown>;
}

export interface SerialLogEntry {
  timestamp: string;
  level: string;
  message: string;
}

export interface SerialStatus {
  pyserial_available: boolean;
  status: ComponentStatus;
  port: string;
  baud_rate: number;
  last_error: string | null;
  last_rx_time: string | null;
  last_raw_frame: string | null;
  frames_received: number;
  frames_rejected: number;
  is_stale: boolean;
  recent_logs: SerialLogEntry[];
}

export interface SerialPortInfo {
  device: string;
  description: string;
  hwid: string;
}

export interface StatusSnapshot {
  mode: OperatingMode;
  timestamp: string;
  backend_uptime_seconds: number;
  effective_state: SecurityState;
  is_stale: boolean;
  telemetry: TelemetryPacket | null;
  stats: {
    last_valid_distance_cm: number | null;
    min_distance_cm: number | null;
    max_distance_cm: number | null;
    last_alarm_time: string | null;
    total_stored_events: number;
    hw_event_count: number | null;
  };
  recent_history: HistoryPoint[];
  mc8051_status: ComponentStatus;
  camera: CameraStatus;
  serial: SerialStatus;
  thresholds: ThresholdSettings;
  recognition?: RecognitionStatus;
  visitor_summary?: VisitorSummary;
}

export interface SecurityEvent {
  id: number;
  date: string;
  time: string;
  timestamp: string;
  distance_cm: number | null;
  threat_level: SecurityState;
  alarm_active: boolean;
  sensor_valid: boolean;
  source: EventSource;
  camera_state: ComponentStatus;
  event_count_hw: number | null;
  note: string | null;
}

export interface AnalyticsResponse {
  mode: OperatingMode;
  has_data: boolean;
  is_demo_data: boolean;
  distance_history: Array<{
    timestamp: string;
    time: string;
    distance_cm: number | null;
    state: SecurityState;
    sensor_valid: boolean;
    source: EventSource;
  }>;
  detection_frequency: Array<{ level: string; count: number }>;
  threat_distribution: Array<{ name: string; value: number }>;
  events_per_hour: Array<{
    hour: string;
    total: number;
    safe: number;
    warning: number;
    danger: number;
    error: number;
  }>;
  summary: {
    min_distance_cm: number | null;
    max_distance_cm: number | null;
    avg_distance_cm: number | null;
    total_events: number;
    total_samples: number;
    danger_events: number;
    sensor_errors: number;
  };
}

export interface DiagnosticsSnapshot {
  mode: OperatingMode;
  backend_status: ComponentStatus;
  backend_uptime_seconds: number;
  mc8051: {
    controller_id: string;
    board: string;
    connection_status: ComponentStatus;
    firmware_version: string | null;
    last_received_data: string | null;
    raw_frame: string | null;
    is_stale: boolean;
    serial_status: ComponentStatus;
    sensor_status: ComponentStatus;
    lcd_status: string;
    buzzer_status: string;
    data_source: EventSource | null;
    explanation: string;
  };
  esp32_cam: {
    module: string;
    role: string;
    availability: ComponentStatus;
    wifi_status: ComponentStatus;
    stream_status: ComponentStatus;
    configured_ip: string | null;
    stream_url: string;
    last_successful_connection: string | null;
    explanation: string;
  };
  serial_bridge: SerialStatus;
  unverified_hardware_items: Array<{
    item: string;
    status: string;
    detail: string;
  }>;
}

export interface FacePhotoRecord {
  id: number;
  identity_id: number;
  image_filename: string;
  image_url: string;
  det_confidence: number;
  blur_score: number;
  quality_score: number;
  face_width: number;
  face_height: number;
  quality_status: string;
  model_name: string;
  created_at: string;
}

export interface IdentityRecord {
  id: number;
  display_name: string;
  short_code: string | null;
  status: IdentityStatus;
  consent_confirmed: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
  photo_count: number;
  photos: FacePhotoRecord[];
}

export interface DetectedFacePreview {
  bbox: number[];
  quality_ok: boolean;
  reject_reason: string | null;
  det_confidence: number;
  blur_score: number;
  quality_score: number;
  matched: boolean;
  ambiguous: boolean;
  identity_id?: number | null;
  display_name: string;
  status_label: string;
  similarity_score: number | null;
  second_best_score?: number | null;
  reason?: string | null;
}

export interface RecognitionStatus {
  running: boolean;
  engine_status: ComponentStatus;
  stream_transport: string;
  camera_module: string;
  model: {
    opencv_available: boolean;
    ready: boolean;
    detector_model: string;
    detector_present: boolean;
    recognizer_model: string;
    recognizer_present: boolean;
    embedding_dim: number;
    metric: string;
    local_only: boolean;
    error: string | null;
  };
  active_gallery_embeddings: number;
  last_error: string | null;
  last_frame_at: string | null;
  last_detection_at: string | null;
  frames_processed: number;
  faces_detected_total: number;
  quality_rejected_total: number;
  latest_faces: DetectedFacePreview[];
  has_annotated_frame: boolean;
  thresholds: {
    similarity_threshold: number;
    ambiguity_margin: number;
    min_det_confidence: number;
    min_face_size_px: number;
    min_blur_variance: number;
    visit_cooldown_seconds: number;
    process_interval_ms: number;
  };
}

export interface VisitorEvent {
  id: number;
  camera_id: string;
  identity_id: number | null;
  person_name: string;
  category: VisitorCategory;
  status_label: string;
  similarity_score: number | null;
  det_confidence: number | null;
  quality_score: number | null;
  first_seen: string;
  last_seen: string;
  duration_seconds: number;
  frame_count: number;
  snapshot_filename: string | null;
  snapshot_url: string | null;
  review_status: ReviewStatus;
  reviewed_at: string | null;
  event_source: VisitorEventSource;
  note: string | null;
}

export interface VisitorSummary {
  total_visits: number;
  authorised_visits: number;
  unrecognised_visits: number;
  pending_review_alerts: number;
  active_identities: number;
  pending_identities: number;
  recent_visits: VisitorEvent[];
}

export interface ToastMessage {
  id: number;
  title: string;
  detail?: string;
  tone: 'info' | 'safe' | 'warning' | 'danger';
}
