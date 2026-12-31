import type {
  CameraSourceType,
  DetectionBox,
  HardwareMode,
  LaptopCameraState,
  SensorPreset,
  TestLabResult,
  UnifiedLogEntry,
  VirtualAnalytics,
  VirtualIdentity,
  VirtualSettings,
  VirtualSnapshot,
} from '../types/virtual';

export function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/telemetry`;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const d = await res.json();
      msg = d.detail || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const vapi = {
  getState: () => req<VirtualSnapshot>('/api/state'),

  setHardwareMode: (mode: HardwareMode) =>
    req<VirtualSnapshot>('/api/hardware/mode', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),

  connectSerial: (port: string, baud_rate: number) =>
    req<{ serial: VirtualSnapshot['physical_hardware']['serial']; state: VirtualSnapshot }>(
      '/api/hardware/serial/connect',
      { method: 'POST', body: JSON.stringify({ port, baud_rate }) }
    ),

  disconnectSerial: () =>
    req<{ serial: VirtualSnapshot['physical_hardware']['serial']; state: VirtualSnapshot }>(
      '/api/hardware/serial/disconnect',
      { method: 'POST' }
    ),

  injectSerialFrame: (frame: string) =>
    req<{ accepted: boolean; error?: string; state: VirtualSnapshot }>(
      '/api/hardware/serial/inject',
      { method: 'POST', body: JSON.stringify({ frame }) }
    ),

  configEsp32: (base_url: string, camera_module = 'RHYX V21-45') =>
    req<VirtualSnapshot>('/api/hardware/esp32/config', {
      method: 'POST',
      body: JSON.stringify({ base_url, camera_module }),
    }),

  probeEsp32: () =>
    req<{ esp32: VirtualSnapshot['physical_hardware']['esp32']; state: VirtualSnapshot }>(
      '/api/hardware/esp32/probe',
      { method: 'POST' }
    ),

  setCameraSource: (camera_source: CameraSourceType) =>
    req<VirtualSnapshot>('/api/hardware/camera-source', {
      method: 'POST',
      body: JSON.stringify({ camera_source }),
    }),

  setDistance: (distance_cm: number) =>
    req<VirtualSnapshot>('/api/sensor/distance', {
      method: 'POST',
      body: JSON.stringify({ distance_cm }),
    }),

  applyPreset: (preset: SensorPreset) =>
    req<VirtualSnapshot>('/api/sensor/preset', {
      method: 'POST',
      body: JSON.stringify({ preset }),
    }),

  setAutoSensor: (enabled: boolean, interval_ms?: number) =>
    req<VirtualSnapshot>('/api/sensor/auto', {
      method: 'POST',
      body: JSON.stringify({ enabled, interval_ms }),
    }),

  setMuted: (muted: boolean) =>
    req<VirtualSnapshot>('/api/buzzer/mute', {
      method: 'POST',
      body: JSON.stringify({ muted }),
    }),

  testBuzzer: () => req<VirtualSnapshot>('/api/buzzer/test', { method: 'POST' }),

  resetSimulation: () => req<VirtualSnapshot>('/api/simulation/reset', { method: 'POST' }),

  reportCameraStatus: (payload: {
    status: LaptopCameraState['status'];
    device_id?: string;
    device_label?: string;
    error?: string;
  }) =>
    req<LaptopCameraState>('/api/camera/status', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeFrame: async (blob: Blob, dataSource = 'REAL_CAMERA', logEvents = true) => {
    const fd = new FormData();
    fd.append('file', blob, 'frame.jpg');
    const res = await fetch(
      `/api/camera/analyze-frame?data_source=${encodeURIComponent(dataSource)}&log_events=${String(logEvents)}`,
      { method: 'POST', body: fd }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<{
      ok: boolean;
      frame_size: { width: number; height: number };
      faces_detected: number;
      authorised_names: string[];
      unknown_count: number;
      quality_rejected: number;
      detections: DetectionBox[];
      new_events: UnifiedLogEntry[];
    }>;
  },

  listIdentities: () =>
    req<{
      identities: VirtualIdentity[];
      active_gallery_embeddings: number;
      model: VirtualSnapshot['recognition']['model'];
    }>('/api/identities'),

  createIdentity: (payload: {
    display_name: string;
    short_code?: string;
    consent_confirmed: boolean;
  }) =>
    req<VirtualIdentity>('/api/identities', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateIdentity: (
    id: number,
    payload: {
      display_name?: string;
      short_code?: string;
      status?: 'ACTIVE' | 'DISABLED' | 'PENDING_NAME';
      consent_confirmed?: boolean;
    }
  ) =>
    req<VirtualIdentity>(`/api/identities/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  uploadIdentityPhoto: async (id: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/identities/${id}/photos`, { method: 'POST', body: fd });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        msg = (await res.json()).detail || msg;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return res.json();
  },

  deleteIdentityPhoto: (id: number, embeddingId: number) =>
    req(`/api/identities/${id}/photos/${embeddingId}`, { method: 'DELETE' }),

  deleteIdentity: (id: number) => req(`/api/identities/${id}`, { method: 'DELETE' }),

  listLogs: (params: {
    search?: string;
    date?: string;
    identity?: string;
    category?: string;
    security_state?: string;
    data_source?: string;
    sort?: 'asc' | 'desc';
  }) => {
    const q = new URLSearchParams();
    if (params.search) q.set('search', params.search);
    if (params.date) q.set('date', params.date);
    if (params.identity) q.set('identity', params.identity);
    if (params.category) q.set('category', params.category);
    if (params.security_state) q.set('security_state', params.security_state);
    if (params.data_source) q.set('data_source', params.data_source);
    if (params.sort) q.set('sort', params.sort);
    return req<{ total: number; events: UnifiedLogEntry[] }>(`/api/logs?${q.toString()}`);
  },

  reviewLog: (id: number, review_status: 'REVIEWED' | 'PENDING_REVIEW') =>
    req<UnifiedLogEntry>(`/api/logs/${id}/review`, {
      method: 'PATCH',
      body: JSON.stringify({ review_status }),
    }),

  deleteLog: (id: number) => req(`/api/logs/${id}`, { method: 'DELETE' }),
  clearLogs: () => req('/api/logs', { method: 'DELETE' }),

  exportLogsUrl: (params: {
    category?: string;
    security_state?: string;
    data_source?: string;
    search?: string;
  }) => {
    const q = new URLSearchParams();
    if (params.category) q.set('category', params.category);
    if (params.security_state) q.set('security_state', params.security_state);
    if (params.data_source) q.set('data_source', params.data_source);
    if (params.search) q.set('search', params.search);
    return `/api/logs/export?${q.toString()}`;
  },

  getAnalytics: () => req<VirtualAnalytics>('/api/analytics'),
  getSettings: () => req<VirtualSettings>('/api/settings'),
  saveSettings: (s: Partial<VirtualSettings>) =>
    req<VirtualSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(s) }),

  runTest: (testId: number) =>
    req<{ result: TestLabResult; state: VirtualSnapshot }>(`/api/testlab/run/${testId}`, {
      method: 'POST',
    }),
};
