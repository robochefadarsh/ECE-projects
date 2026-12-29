import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getWsUrl } from '../services/api';
import type { StatusSnapshot, SystemSettings, ToastMessage } from '../types';

export function useChimeraStream() {
  const [status, setStatus] = useState<StatusSnapshot | null>(null);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [backendConnected, setBackendConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const lastStateRef = useRef<string | null>(null);
  const toastIdRef = useRef(1);
  const notificationsRef = useRef(true);

  const pushToast = useCallback(
    (title: string, detail: string | undefined, tone: ToastMessage['tone'] = 'info') => {
      const id = toastIdRef.current++;
      setToasts((prev) => [{ id, title, detail, tone }, ...prev].slice(0, 4));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [st, cfg] = await Promise.all([api.getStatus(), api.getSettings()]);
      setStatus(st);
      setSettings(cfg);
      notificationsRef.current = cfg.dashboard.notifications_enabled;
      setBackendConnected(true);
    } catch {
      setBackendConnected(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (settings) {
      notificationsRef.current = settings.dashboard.notifications_enabled;
    }
  }, [settings]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      try {
        ws = new WebSocket(getWsUrl());
      } catch {
        setBackendConnected(false);
        reconnectTimer = setTimeout(connect, 3000);
        return;
      }

      ws.onopen = () => {
        setBackendConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'recognition_update' && msg.recognition) {
            setStatus((prev) =>
              prev
                ? {
                    ...prev,
                    recognition: msg.recognition,
                    visitor_summary: msg.visitor_summary || prev.visitor_summary,
                  }
                : prev
            );
            setBackendConnected(true);
            return;
          }
          if (msg.type === 'visitor_event' && msg.event) {
            setStatus((prev) =>
              prev
                ? {
                    ...prev,
                    visitor_summary: msg.visitor_summary || prev.visitor_summary,
                  }
                : prev
            );
            if (msg.is_new && notificationsRef.current) {
              const ev = msg.event;
              if (ev.category === 'AUTHORISED') {
                pushToast(
                  `Authorised: ${ev.person_name}`,
                  'Matched against consented Identity Registry (logged).',
                  'safe'
                );
              } else {
                pushToast(
                  'Unrecognised — Verification Required',
                  'Face not matched in registry. Review in People Activity Log.',
                  'warning'
                );
              }
            }
            return;
          }
          if (
            (msg.type === 'visitor_event_updated' ||
              msg.type === 'visitor_event_deleted' ||
              msg.type === 'visitor_events_cleared') &&
            msg.visitor_summary
          ) {
            setStatus((prev) =>
              prev ? { ...prev, visitor_summary: msg.visitor_summary } : prev
            );
            return;
          }
          if (msg.status) {
            const nextStatus: StatusSnapshot = msg.status;
            setStatus(nextStatus);
            setBackendConnected(true);

            // Notify on important security state transitions
            const prev = lastStateRef.current;
            const curr = nextStatus.effective_state;
            lastStateRef.current = curr;
            if (prev && prev !== curr && notificationsRef.current) {
              if (curr === 'DANGER') {
                pushToast(
                  nextStatus.mode === 'DEMO' ? 'DEMO: Danger State' : 'Danger Alarm Active',
                  'MC8051 reported critical proximity (< danger threshold).',
                  'danger'
                );
              } else if (curr === 'WARNING') {
                pushToast(
                  nextStatus.mode === 'DEMO' ? 'DEMO: Warning State' : 'Object Detected',
                  'MC8051 reported proximity inside warning zone.',
                  'warning'
                );
              } else if (curr === 'SENSOR_ERROR') {
                pushToast(
                  'Ultrasonic Sensor Error',
                  'Echo timeout or invalid reading reported; never treated as 0 cm.',
                  'warning'
                );
              }
            }
          }
        } catch {
          // ignore malformed ws frame
        }
      };

      ws.onclose = () => {
        setBackendConnected(false);
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [pushToast]);

  // Periodic fallback poll for stale-data updates even when no new frames arrive
  useEffect(() => {
    const id = setInterval(() => {
      api
        .getStatus()
        .then((st) => {
          setStatus(st);
          setBackendConnected(true);
        })
        .catch(() => setBackendConnected(false));
    }, 3000);
    return () => clearInterval(id);
  }, []);

  return {
    status,
    setStatus,
    settings,
    setSettings,
    backendConnected,
    loading,
    toasts,
    pushToast,
    dismissToast,
    refreshAll,
  };
}
