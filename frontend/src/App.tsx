import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Camera,
  Cpu,
  FlaskConical,
  LayoutDashboard,
  Menu,
  RefreshCw,
  ScanFace,
  Settings,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { BrandLogo } from './components/BrandLogo';
import { ConfirmDialog } from './components/ConfirmDialog';
import { OverviewPage } from './pages/virtual/OverviewPage';
import { TestLabPage } from './pages/virtual/TestLabPage';
import { VirtualAnalyticsPage } from './pages/virtual/VirtualAnalyticsPage';
import { VirtualHardwarePage } from './pages/virtual/VirtualHardwarePage';
import { VirtualLogsPage } from './pages/virtual/VirtualLogsPage';
import { VirtualRegistryPage } from './pages/virtual/VirtualRegistryPage';
import { VirtualSettingsPage } from './pages/virtual/VirtualSettingsPage';
import { VirtualSurveillancePage } from './pages/virtual/VirtualSurveillancePage';
import { getWsUrl, vapi } from './services/virtualApi';
import type { HardwareMode, VirtualPageId, VirtualSnapshot } from './types/virtual';

interface Toast {
  id: number;
  title: string;
  detail?: string;
  tone: 'info' | 'safe' | 'warning' | 'danger';
}

const NAV: Array<{ id: VirtualPageId; label: string; sub: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', sub: 'Status & LCD/Buzzer', icon: LayoutDashboard },
  { id: 'surveillance', label: 'Live Surveillance', sub: 'Laptop webcam AI', icon: Camera },
  { id: 'identities', label: 'Identity Registry', sub: '4 authorised slots', icon: ScanFace },
  { id: 'logs', label: 'Visitor Logs', sub: 'Events & snapshots', icon: Users },
  { id: 'hardware', label: 'Hardware & Bridge', sub: 'Virtual / Actual 8051', icon: Cpu },
  { id: 'testlab', label: 'Test Lab', sub: '8 preset scenarios', icon: FlaskConical },
  { id: 'analytics', label: 'Analytics', sub: 'Charts & trends', icon: BarChart3 },
  { id: 'settings', label: 'Settings', sub: 'Thresholds & policy', icon: Settings },
];

export default function App() {
  const [snap, setSnap] = useState<VirtualSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<VirtualPageId>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [now, setNow] = useState(new Date());
  const [modeConfirm, setModeConfirm] = useState<HardwareMode | null>(null);

  const switchMode = async (target: HardwareMode) => {
    setModeConfirm(null);
    try {
      const next = await vapi.setHardwareMode(target);
      setSnap(next);
      notify(
        target === 'ACTUAL' ? 'Switched to ACTUAL HARDWARE MODE' : 'Switched to SIMULATED HARDWARE MODE',
        target === 'ACTUAL'
          ? 'Connect your physical W78E052D COM port in Hardware & Bridge. Virtual controls disabled.'
          : 'Virtual 8051, HC-SR04, LCD, and active buzzer simulation enabled.',
        target === 'ACTUAL' ? 'warning' : 'info'
      );
    } catch (err) {
      notify('Mode Switch Failed', (err as Error).message, 'danger');
    }
  };

  const notify = useCallback((title: string, detail?: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((p) => [{ id, title, detail, tone }, ...p].slice(0, 4));
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 4200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await vapi.getState();
      setSnap(s);
      setConnected(true);
    } catch {
      setConnected(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let dead = false;
    const open = () => {
      if (dead) return;
      try {
        ws = new WebSocket(getWsUrl());
      } catch {
        timer = setTimeout(open, 2500);
        return;
      }
      ws.onopen = () => setConnected(true);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.data) {
            setSnap(msg.data);
            setConnected(true);
          }
          if (msg.type === 'visitor_event' && Array.isArray(msg.new_events)) {
            for (const e of msg.new_events) {
              if (e.category === 'AUTHORISED') {
                notify(`Authorised: ${e.person_identity}`, 'Visit recorded locally.', 'safe');
              } else {
                notify('Unrecognised Person', 'Verification required — logged in Visitor Logs.', 'warning');
              }
            }
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        setConnected(false);
        if (!dead) timer = setTimeout(open, 2500);
      };
    };
    open();
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [notify]);

  const navClick = (id: VirtualPageId) => {
    setPage(id);
    setSidebarOpen(false);
  };

  return (
    <div className="flex h-screen overflow-hidden bg-[#06090F] text-slate-100">
      {sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-black/70 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-[#1B283D] bg-[#080C14] transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#1B283D] px-4">
          <BrandLogo />
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-400">
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navClick(item.id)}
                className={`flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left transition ${
                  active
                    ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                    : 'border-transparent text-slate-400 hover:bg-[#0F1726] hover:text-slate-200'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-cyan-400' : 'text-slate-500'}`} />
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-xs font-semibold">{item.label}</div>
                  <div className="truncate text-[10px] text-slate-500">{item.sub}</div>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#1B283D] p-3">
          <div className="rounded border border-cyan-500/25 bg-[#0B121E] p-2.5 font-mono text-[9px] leading-relaxed text-slate-400">
            <div className="font-bold text-cyan-300">HAL ARCHITECTURE READY</div>
            Swap Virtual 8051 / HC-SR04 / LCD / Buzzer with physical W78E052D serial later.
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[#1B283D] bg-[#080C14]/95 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setSidebarOpen(true)} className="rounded border border-[#1B283D] p-1.5 text-slate-300 lg:hidden">
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-mono text-xs font-bold uppercase tracking-[0.16em] text-slate-100 sm:text-sm">
                CHIMERA X <span className="hidden text-slate-500 md:inline">— Virtual 8051 AI Security System</span>
              </h1>
              <p className="hidden truncate font-mono text-[9px] uppercase tracking-[0.16em] text-cyan-400/80 sm:block">
                Laptop Webcam • Local YuNet+SFace • Emulated W78E052D
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Interchangeable Dual-Mode Toggle */}
            <div className="flex items-center rounded-md border border-[#263956] bg-[#06090F] p-0.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => snap?.hardware_mode !== 'SIMULATED' && setModeConfirm('SIMULATED')}
                className={`rounded px-2 py-1 font-bold uppercase transition ${
                  snap?.hardware_mode !== 'ACTUAL'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Use Virtual 8051, HC-SR04, LCD, and active buzzer"
              >
                Simulated
              </button>
              <button
                type="button"
                onClick={() => snap?.hardware_mode !== 'ACTUAL' && setModeConfirm('ACTUAL')}
                className={`rounded px-2 py-1 font-bold uppercase transition ${
                  snap?.hardware_mode === 'ACTUAL'
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/45'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Connect physical W78E052D MC8051 via USB-to-Serial"
              >
                Actual HW
              </button>
            </div>
            <span
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                connected
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
              }`}
            >
              {connected ? 'API LIVE' : 'OFFLINE'}
            </span>
            <span className="hidden font-mono text-[11px] text-slate-300 tabular-nums md:inline">
              {now.toLocaleTimeString([], { hour12: false })}
            </span>
          </div>
        </header>

        {/* Active Hardware Mode Banner */}
        {snap && (
          <div
            className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider ${
              snap.hardware_mode === 'ACTUAL'
                ? snap.virtual_8051.cpu_status === 'CONNECTED'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                : 'border-cyan-500/25 bg-cyan-500/10 text-cyan-200'
            }`}
          >
            <span>
              {snap.hardware_mode === 'ACTUAL'
                ? `ACTUAL HARDWARE MODE — Physical W78E052D (${snap.virtual_8051.cpu_status})`
                : 'SIMULATED HARDWARE MODE — Virtual 8051, HC-SR04, LCD & Buzzer'}
            </span>
            <button
              type="button"
              onClick={() => navClick('hardware')}
              className="underline decoration-dotted hover:text-white"
            >
              {snap.hardware_mode === 'ACTUAL' ? 'Open Serial Bridge' : 'Open Virtual Bench'}
            </button>
          </div>
        )}

        {!loading && !connected && (
          <div className="flex items-center justify-between border-b border-red-500/40 bg-red-500/15 px-4 py-1.5 text-xs text-red-200">
            <span className="inline-flex items-center gap-2">
              <WifiOff className="h-4 w-4" /> Backend offline. Start FastAPI on port 8000.
            </span>
            <button onClick={refresh} className="inline-flex items-center gap-1 rounded border border-red-400/40 bg-[#0B121E] px-2 py-0.5 font-mono text-[10px]">
              <RefreshCw className="h-3 w-3" /> Retry
            </button>
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-4 lg:p-5">
          {loading || !snap ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="h-40 animate-pulse rounded-lg bg-[#0F1726]" />
              <div className="h-40 animate-pulse rounded-lg bg-[#0F1726]" />
            </div>
          ) : page === 'overview' ? (
            <OverviewPage snap={snap} onState={setSnap} onNavigate={navClick} onNotify={notify} />
          ) : page === 'surveillance' ? (
            <VirtualSurveillancePage snap={snap} onNavigate={navClick} onNotify={notify} />
          ) : page === 'identities' ? (
            <VirtualRegistryPage onRefresh={refresh} onNotify={notify} />
          ) : page === 'logs' ? (
            <VirtualLogsPage onRefresh={refresh} onNotify={notify} />
          ) : page === 'hardware' ? (
            <VirtualHardwarePage snap={snap} onState={setSnap} onNotify={notify} />
          ) : page === 'testlab' ? (
            <TestLabPage snap={snap} onState={setSnap} onNavigate={navClick} onNotify={notify} />
          ) : page === 'analytics' ? (
            <VirtualAnalyticsPage snap={snap} />
          ) : (
            <VirtualSettingsPage settings={snap.settings} onSaved={setSnap} onNotify={notify} />
          )}
        </main>
      </div>

      {/* Toasts */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-xs flex-col gap-2 px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start justify-between gap-2 rounded border p-3 shadow-xl ${
              t.tone === 'danger'
                ? 'border-red-500/50 bg-[#1A0B0E]'
                : t.tone === 'warning'
                  ? 'border-amber-500/50 bg-[#1A1308]'
                  : t.tone === 'safe'
                    ? 'border-emerald-500/45 bg-[#081510]'
                    : 'border-cyan-500/40 bg-[#0B121E]'
            }`}
          >
            <div>
              <p className="text-xs font-semibold text-slate-100">{t.title}</p>
              {t.detail && <p className="mt-0.5 text-[11px] text-slate-300">{t.detail}</p>}
            </div>
            <button onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))} className="text-slate-400">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={modeConfirm !== null}
        title={
          modeConfirm === 'ACTUAL'
            ? 'Switch to ACTUAL HARDWARE MODE?'
            : 'Switch to SIMULATED HARDWARE MODE?'
        }
        description={
          modeConfirm === 'ACTUAL'
            ? 'Virtual sensor sliders, buzzer tests, and Test Lab simulation presets will be paused. Live security state will come ONLY from your physical W78E052D over USB-to-Serial (shown as DISCONNECTED until a COM port sends valid UART frames).'
            : 'Closes any active serial connection and switches back to the Virtual 8051 microcontroller, virtual HC-SR04 slider, virtual 16×2 LCD, and virtual buzzer.'
        }
        confirmLabel={modeConfirm === 'ACTUAL' ? 'Switch to Actual HW' : 'Switch to Simulated'}
        tone="warning"
        onConfirm={() => modeConfirm && switchMode(modeConfirm)}
        onCancel={() => setModeConfirm(null)}
      />
    </div>
  );
}
