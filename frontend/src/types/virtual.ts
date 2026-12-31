export type VirtualPageId =
  | 'overview'
  | 'surveillance'
  | 'identities'
  | 'logs'
  | 'hardware'
  | 'testlab'
  | 'analytics'
  | 'settings';

export type SecurityLevel = 'SAFE' | 'WARNING' | 'DANGER' | 'SENSOR_ERROR' | 'DISCONNECTED';
export type HardwareMode = 'SIMULATED' | 'ACTUAL';
export type CameraSourceType = 'LAPTOP_WEBCAM' | 'ESP32_CAM';
export type BuzzerPattern = 'OFF' | 'WARNING_PULSE' | 'DANGER_CONTINUOUS' | 'TEST_BEEP';
export type SensorPreset = 'SAFE' | 'WARNING' | 'DANGER' | 'DISCONNECTED' | 'RANDOM';

export interface VirtualLcdState {
  display_type: string;
  line1: string;
  line2: string;
  backlight: 'green' | 'amber' | 'red' | 'orange';
  updated_at: string;
  mode: string;
}

export interface VirtualBuzzerState {
  device: string;
  active: boolean;
  pattern: BuzzerPattern;
  muted: boolean;
  audible: boolean;
  activation_count: number;
  last_activated_at: string | null;
  controlled_by: string;
}

export interface Virtual8051State {
  banner: string;
  mode: string;
  mcu_model: string;
  cpu_status: string;
  clock_mhz: number;
  cycle_count: number;
  state: SecurityLevel;
  reason_code: string;
  reason_text: string;
  event_counter: number;
  started_at: string;
  last_eval_at: string;
  distance_cm: number | null;
  echo_time_us: number | null;
  sensor_status: string;
  unknown_face_alert: boolean;
  authorised_person: string | null;
  thresholds: {
    danger_max_cm: number;
    warning_max_cm: number;
    alarm_on_unknown_face: boolean;
    buzzer_on_warning: boolean;
  };
  ports: {
    P0: string;
    P1: string;
    P2: string;
    P3: string;
    bits: {
      safe_led: boolean;
      warning_led: boolean;
      danger_led: boolean;
      sensor_error_led: boolean;
      ultrasonic_trig: boolean;
      ultrasonic_echo: boolean;
      buzzer_out: boolean;
      unknown_face_flag: boolean;
    };
  };
  lcd: VirtualLcdState;
  buzzer: VirtualBuzzerState;
  pin_note: string;
}

export interface UltrasonicState {
  sensor_type: string;
  connected: boolean;
  auto_mode: boolean;
  interval_ms: number;
  manual_distance_cm: number;
  trig_pulse_count: number;
  formula: string;
  reading: {
    distance_cm: number | null;
    echo_time_us: number | null;
    trig_active: boolean;
    echo_active: boolean;
    sensor_valid: boolean;
    status: string;
    error_reason: string | null;
    source: string;
    timestamp: string;
  };
  history: Array<{
    time: string;
    timestamp: string;
    distance_cm: number | null;
    echo_time_us: number | null;
    sensor_valid: boolean;
    status: string;
  }>;
}

export interface LaptopCameraState {
  source: string;
  status: 'CONNECTED' | 'DISCONNECTED' | 'PERMISSION_DENIED' | 'ERROR';
  device_id: string | null;
  device_label: string;
  last_error: string | null;
  last_frame_at: string | null;
  frames_analyzed: number;
  note: string;
}

export interface DetectionBox {
  bbox: [number, number, number, number];
  quality_ok: boolean;
  reject_reason: string | null;
  det_confidence: number;
  blur_score: number;
  matched: boolean;
  ambiguous: boolean;
  identity_id?: number;
  display_name: string;
  status_label: string;
  similarity_score: number | null;
  second_best_score?: number | null;
}

export interface UnifiedLogEntry {
  id: number;
  timestamp: string;
  event_type: string;
  person_identity: string;
  identity_id: number | null;
  category: 'AUTHORISED' | 'UNKNOWN' | 'HARDWARE_EVENT';
  similarity_score: number | null;
  det_confidence: number | null;
  camera_status: string;
  distance_cm: number | null;
  echo_time_us: number | null;
  security_state: SecurityLevel;
  buzzer_active: boolean;
  snapshot_filename: string | null;
  snapshot_url: string | null;
  first_seen: string;
  last_seen: string;
  duration_seconds: number;
  frame_count: number;
  review_status: 'AUTO_LOGGED' | 'PENDING_REVIEW' | 'REVIEWED';
  reviewed_at: string | null;
  data_source: string;
  note: string | null;
}

export interface VirtualIdentity {
  id: number;
  display_name: string;
  short_code: string | null;
  status: 'ACTIVE' | 'DISABLED' | 'PENDING_NAME';
  consent_confirmed: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
  photo_count: number;
  photos: Array<{
    id: number;
    identity_id: number;
    image_filename: string;
    image_url: string;
    det_confidence: number;
    blur_score: number;
    quality_score: number;
    face_width: number;
    face_height: number;
    created_at: string;
  }>;
}

export interface VirtualSettings {
  danger_max_cm: number;
  warning_max_cm: number;
  alarm_on_unknown_face: boolean;
  buzzer_on_warning: boolean;
  similarity_threshold: number;
  ambiguity_margin: number;
  min_det_confidence: number;
  min_face_size_px: number;
  min_blur_variance: number;
  visit_cooldown_seconds: number;
  save_unknown_snapshots: boolean;
  save_authorised_snapshots: boolean;
  retention_days: number;
  auto_interval_ms: number;
  mirror_webcam: boolean;
  muted: boolean;
  hardware_mode: HardwareMode;
  serial_port: string;
  serial_baud_rate: number;
  stale_timeout_s: number;
  camera_source: CameraSourceType;
  esp32_base_url: string;
  esp32_camera_module: string;
}

export interface PhysicalHardwareState {
  serial: {
    pyserial_available: boolean;
    status: string;
    port: string;
    baud_rate: number;
    last_error: string | null;
    last_rx_time: string | null;
    last_raw_frame: string | null;
    frames_received: number;
    frames_rejected: number;
    is_stale: boolean;
    recent_logs: Array<{ timestamp: string; level: string; message: string }>;
  };
  ports: Array<{ device: string; description: string; hwid: string }>;
  esp32: {
    status: string;
    wifi_status: string;
    configured: boolean;
    configured_ip: string | null;
    camera_module: string;
    base_url: string;
    stream_url: string;
    capture_url: string;
    status_url: string;
    last_successful_connection: string | null;
    last_error: string | null;
  };
  camera_source: CameraSourceType;
}

export interface TestLabResult {
  test_id: number;
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
  lcd?: string;
  buzzer?: boolean;
  action_required?: string;
}

export interface VirtualAnalytics {
  total_visitors: number;
  authorised_count: number;
  unrecognised_count: number;
  pending_review_count: number;
  total_events: number;
  min_distance_cm: number | null;
  avg_distance_cm: number | null;
  recognised_vs_unknown: Array<{ name: string; value: number }>;
  security_state_distribution: Array<{ name: string; value: number }>;
  event_frequency: Array<{ hour: string; authorised: number; unknown: number; sensor: number }>;
  distance_history: Array<{ time: string; distance_cm: number | null; state: string }>;
}

export interface VirtualSnapshot {
  mode_banner: string;
  hardware_mode: HardwareMode;
  timestamp: string;
  virtual_8051: Virtual8051State;
  sensor: UltrasonicState;
  lcd: VirtualLcdState;
  buzzer: VirtualBuzzerState;
  physical_hardware: PhysicalHardwareState;
  camera: LaptopCameraState;
  recognition: {
    model: {
      opencv_available: boolean;
      ready: boolean;
      detector_model: string;
      recognizer_model: string;
      embedding_dim: number;
      metric: string;
      local_only: boolean;
      error: string | null;
    };
    active_gallery_embeddings: number;
    active_identities: number;
    pending_identities: number;
    last_recognition_at: string | null;
    frame_size: { width: number; height: number };
    latest_detections: DetectionBox[];
    similarity_threshold: number;
  };
  summary: {
    total_visitors: number;
    authorised_count: number;
    unrecognised_count: number;
    pending_review_count: number;
    total_events: number;
  };
  recent_logs: UnifiedLogEntry[];
  settings: VirtualSettings;
  last_test_result: TestLabResult | null;
}
