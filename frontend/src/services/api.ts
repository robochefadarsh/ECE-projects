import type {
  AnalyticsResponse,
  CameraStatus,
  DiagnosticsSnapshot,
  IdentityRecord,
  IdentityStatus,
  OperatingMode,
  RecognitionStatus,
  ReviewStatus,
  SecurityEvent,
  SerialPortInfo,
  SerialStatus,
  StatusSnapshot,
  SystemSettings,
  TelemetryPacket,
  VisitorEvent,
  VisitorSummary,
} from '../types';

const BACKEND_URL_STORAGE_KEY = 'chimera_x_backend_url';

export function getStoredBackendUrl(): string {
  try {
    return (localStorage.getItem(BACKEND_URL_STORAGE_KEY) || '').trim().replace(/\/$/, '');
  } catch {
    return '';
  }
}

export function setStoredBackendUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/$/, '');
    if (!clean) {
      localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
    } else {
      localStorage.setItem(BACKEND_URL_STORAGE_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function resolveMediaUrl(path: string | null | undefined): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const base = getStoredBackendUrl();
  return base ? `${base}${path}` : path;
}

function apiUrl(path: string): string {
  const base = getStoredBackendUrl();
  return base ? `${base}${path}` : path;
}

export function getWsUrl(): string {
  const base = getStoredBackendUrl();
  if (base) {
    const wsBase = base.replace(/^http/i, 'ws');
    return `${wsBase}/ws/telemetry`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/telemetry`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data.detail || data.error || detail;
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getStatus: () => request<StatusSnapshot>('/api/status'),

  setMode: (mode: OperatingMode) =>
    request<StatusSnapshot>('/api/mode', {
      method: 'POST',
      body: JSON.stringify({ mode, confirm: true }),
    }),

  getEvents: (params: {
    threat_level?: string;
    search?: string;
    sort?: 'asc' | 'desc';
    limit?: number;
    include_simulated?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params.threat_level) q.set('threat_level', params.threat_level);
    if (params.search) q.set('search', params.search);
    if (params.sort) q.set('sort', params.sort);
    if (params.limit) q.set('limit', String(params.limit));
    if (params.include_simulated !== undefined) {
      q.set('include_simulated', String(params.include_simulated));
    }
    return request<{ mode: OperatingMode; total: number; events: SecurityEvent[] }>(
      `/api/events?${q.toString()}`
    );
  },

  clearEvents: () =>
    request<{ mode: OperatingMode; deleted_count: number }>('/api/events', {
      method: 'DELETE',
    }),

  exportEventsUrl: (params: { threat_level?: string; search?: string; sort?: 'asc' | 'desc' }) => {
    const q = new URLSearchParams();
    if (params.threat_level) q.set('threat_level', params.threat_level);
    if (params.search) q.set('search', params.search);
    if (params.sort) q.set('sort', params.sort);
    return apiUrl(`/api/events/export?${q.toString()}`);
  },

  getAnalytics: (historyLimit = 120) =>
    request<AnalyticsResponse>(`/api/analytics?history_limit=${historyLimit}`),

  getDiagnostics: () => request<DiagnosticsSnapshot>('/api/diagnostics'),

  getSettings: () => request<SystemSettings>('/api/settings'),

  saveSettings: (settings: SystemSettings) =>
    request<SystemSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  updateCameraConfig: (payload: {
    base_url?: string;
    stream_url?: string;
    capture_url?: string;
    status_url?: string;
    refresh_interval_ms?: number;
    auto_reconnect?: boolean;
    fit_mode?: 'contain' | 'cover';
  }) =>
    request<CameraStatus>('/api/camera/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  probeCamera: () =>
    request<CameraStatus>('/api/camera/probe', { method: 'POST' }),

  reportCameraClientState: (state: 'CONNECTED' | 'ERROR' | 'DISCONNECTED', error?: string) =>
    request<CameraStatus>('/api/camera/client-state', {
      method: 'POST',
      body: JSON.stringify({ state, error }),
    }),

  getSerialPorts: () =>
    request<{ ports: SerialPortInfo[]; status: SerialStatus }>('/api/serial/ports'),

  connectSerial: (port: string, baud_rate: number) =>
    request<SerialStatus>('/api/serial/connect', {
      method: 'POST',
      body: JSON.stringify({ port, baud_rate }),
    }),

  disconnectSerial: () =>
    request<SerialStatus>('/api/serial/disconnect', { method: 'POST' }),

  simulateFrame: (frame: string) =>
    request<{
      accepted: boolean;
      error?: string;
      packet?: TelemetryPacket;
      serial: SerialStatus;
    }>('/api/serial/simulate/frame', {
      method: 'POST',
      body: JSON.stringify({ frame }),
    }),

  simulatePreset: (payload: {
    scenario: 'SAFE' | 'WARNING' | 'DANGER' | 'SENSOR_ERROR' | 'MALFORMED';
    distance_cm?: number;
    format: 'json' | 'kv' | 'csv';
  }) =>
    request<{
      raw_frame: string;
      accepted: boolean;
      error?: string;
      packet?: TelemetryPacket;
      serial: SerialStatus;
    }>('/api/serial/simulate/preset', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // -------------------- Identity Registry --------------------

  getIdentities: () =>
    request<{
      identities: IdentityRecord[];
      active_gallery_embeddings: number;
      model: RecognitionStatus['model'];
    }>('/api/identities'),

  createIdentity: (payload: {
    display_name: string;
    short_code?: string;
    consent_confirmed: boolean;
    notes?: string;
  }) =>
    request<IdentityRecord>('/api/identities', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateIdentity: (
    identityId: number,
    payload: {
      display_name?: string;
      short_code?: string;
      status?: IdentityStatus;
      consent_confirmed?: boolean;
      notes?: string;
    }
  ) =>
    request<IdentityRecord>(`/api/identities/${identityId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteIdentity: (identityId: number) =>
    request<{ deleted_identity_id: number; deleted_photos: number }>(
      `/api/identities/${identityId}`,
      { method: 'DELETE' }
    ),

  uploadIdentityPhoto: async (identityId: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(apiUrl(`/api/identities/${identityId}/photos`), {
      method: 'POST',
      body: fd,
    });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const d = await res.json();
        detail = d.detail || detail;
      } catch {
        // ignore
      }
      throw new Error(detail);
    }
    return res.json();
  },

  deleteIdentityPhoto: (identityId: number, embeddingId: number) =>
    request<{ deleted_embedding_id: number }>(
      `/api/identities/${identityId}/photos/${embeddingId}`,
      { method: 'DELETE' }
    ),

  // -------------------- Face Recognition --------------------

  getRecognitionStatus: () => request<RecognitionStatus>('/api/recognition/status'),

  startRecognition: () =>
    request<RecognitionStatus>('/api/recognition/start', { method: 'POST' }),

  stopRecognition: () =>
    request<RecognitionStatus>('/api/recognition/stop', { method: 'POST' }),

  latestAnnotatedFrameUrl: (tick: number) =>
    apiUrl(`/api/recognition/latest-frame?t=${tick}`),

  analyzeTestImage: async (file: File, logEvent = true) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(
      apiUrl(`/api/recognition/analyze-image?log_event=${String(logEvent)}`),
      { method: 'POST', body: fd }
    );
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const d = await res.json();
        detail = d.detail || detail;
      } catch {
        // ignore
      }
      throw new Error(detail);
    }
    return res.json();
  },

  // -------------------- People Activity Log --------------------

  getVisitors: (params: {
    category?: string;
    review_status?: string;
    event_source?: string;
    date?: string;
    search?: string;
    sort?: 'asc' | 'desc';
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params.category) q.set('category', params.category);
    if (params.review_status) q.set('review_status', params.review_status);
    if (params.event_source) q.set('event_source', params.event_source);
    if (params.date) q.set('date', params.date);
    if (params.search) q.set('search', params.search);
    if (params.sort) q.set('sort', params.sort);
    if (params.limit) q.set('limit', String(params.limit));
    return request<{ total: number; events: VisitorEvent[]; summary: VisitorSummary }>(
      `/api/visitors?${q.toString()}`
    );
  },

  reviewVisitor: (visitId: number, review_status: ReviewStatus, note?: string) =>
    request<VisitorEvent>(`/api/visitors/${visitId}/review`, {
      method: 'PATCH',
      body: JSON.stringify({ review_status, note }),
    }),

  deleteVisitor: (visitId: number) =>
    request<{ deleted_id: number }>(`/api/visitors/${visitId}`, {
      method: 'DELETE',
    }),

  clearVisitors: (event_source?: string) => {
    const q = event_source ? `?event_source=${encodeURIComponent(event_source)}` : '';
    return request<{ deleted_snapshots: number }>(`/api/visitors${q}`, {
      method: 'DELETE',
    });
  },

  exportVisitorsUrl: (params: {
    category?: string;
    review_status?: string;
    event_source?: string;
    date?: string;
    search?: string;
    sort?: 'asc' | 'desc';
  }) => {
    const q = new URLSearchParams();
    if (params.category) q.set('category', params.category);
    if (params.review_status) q.set('review_status', params.review_status);
    if (params.event_source) q.set('event_source', params.event_source);
    if (params.date) q.set('date', params.date);
    if (params.search) q.set('search', params.search);
    if (params.sort) q.set('sort', params.sort);
    return apiUrl(`/api/visitors/export?${q.toString()}`);
  },
};
