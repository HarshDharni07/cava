/**
 * LiveMonitoring.tsx — CAVA v1
 * Single-stream with: MJPEG feed, bbox overlays (label #id conf%), scene panel,
 * detected objects list, people count, frame counter, WS live data.
 *
 * Backend endpoints used:
 *   WS   ws://localhost:8000/ws/live        → FrameData (frame_id, detections[], scene, interaction)
 *   GET  http://localhost:8000/stream/video → MJPEG stream
 *   GET  http://localhost:8000/api/alerts   → AlertRecord[]
 *   GET  http://localhost:8000/api/system/status
 *   POST http://localhost:8000/api/system/start|stop
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AlertTriangle, Camera, Square, TrendingUp,
  Video, Users, Play, Wifi, WifiOff, Eye, Info, Loader2,
} from 'lucide-react';
import { AreaChart, Area, ResponsiveContainer, Tooltip } from 'recharts';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL, WS_BASE_URL } from '../../config/api';
import { useBrowserVision, BrowserFrameData } from '../hooks/useBrowserVision';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Detection {
  id: number;            // SORT tracker integer ID
  label: string;         // e.g. "person"
  confidence: number;    // 0‒1
  priority: number;      // 1=person, 2=workspace, 3=context, 4=noise
  bbox: [number, number, number, number]; // [x1, y1, x2, y2] absolute AI-frame pixels
}

interface ScenePayload {
  label: string;
  confidence: number;
}

interface FrameData {
  frame_id: number;
  timestamp: string;
  frame_width: number;
  frame_height: number;
  fps: number;
  zone_type: string;     // 'desk' | 'overhead' | 'break_room' | 'canteen'
  scene: ScenePayload;
  interaction: string | null;
  detections: Detection[];
}

interface AlertRecord {
  id: number;
  severity: string;  // 'low' | 'medium' | 'high' | 'critical'
  type: string;      // alert title
  message: string;
  status: string;
  time: string;      // pre-formatted "HH:MM"
}

interface ActivityPoint { t: string; count: number; }

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function LiveMonitoring() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const bg = isDark ? 'bg-[#05050A]' : 'bg-[#FFFBF5]';
  const panel = isDark ? 'bg-[#0F131D] border-cyan-500/20' : 'bg-white border-amber-200';
  const muted = isDark ? 'text-gray-400' : 'text-gray-600';
  const accent = isDark ? '#06B6D4' : '#D97706';
  const accentCls = isDark ? 'text-cyan-400' : 'text-amber-600';

  const [frameData, setFrameData] = useState<FrameData | null>(null);
  const [activity, setActivity] = useState<ActivityPoint[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [sysRunning, setSysRunning] = useState<boolean | null>(null);
  const [cloudDemoMode, setCloudDemoMode] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const lastActivityUpdate = useRef<number>(0);  // throttle chart to 2fps

  const pushFrameToUI = useCallback((frame: FrameData | BrowserFrameData) => {
    setFrameData(frame);
    const nowMs = Date.now();
    if (nowMs - lastActivityUpdate.current >= 500) {
      lastActivityUpdate.current = nowMs;
      const now = new Date();
      const t = `${now.getMinutes()}:${String(now.getSeconds()).padStart(2, '0')}`;
      setActivity(prev => {
        const next = [...prev, { t, count: frame.detections.length }];
        return next.length > 30 ? next.slice(next.length - 30) : next;
      });
    }
  }, []);

  const {
    videoRef,
    browserRunning,
    modelLoading,
    cameraError,
    startBrowserVision,
    stopBrowserVision,
  } = useBrowserVision(pushFrameToUI);

  const fetchAlerts = useCallback(() => {
    fetch(`${API_BASE_URL}/api/alerts`)
      .then(r => r.json())
      .then((d: AlertRecord[]) => setAlerts(d.slice(0, 5)))
      .catch(() => { });
  }, []);

  const fetchStatus = useCallback(() => {
    fetch(`${API_BASE_URL}/api/system/status`)
      .then(r => r.json())
      .then(d => {
        setCloudDemoMode(Boolean(d.cloud_demo_mode));
        setSysRunning(Boolean(d.running));
      })
      .catch(() => setSysRunning(false));
  }, []);

  useEffect(() => {
    fetchStatus();
    fetchAlerts();

    let reconnectTimer: ReturnType<typeof setTimeout>;
    const alertPoll = setInterval(fetchAlerts, 15_000);

    if (cloudDemoMode) {
      return () => {
        clearInterval(alertPoll);
      };
    }

    const connect = () => {
      const ws = new WebSocket(`${WS_BASE_URL}/ws/live`);
      wsRef.current = ws;

      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        // Auto-reconnect after 3 seconds if the connection drops
        reconnectTimer = setTimeout(connect, 3000);
      };
      ws.onerror = () => ws.close(); // let onclose handle the reconnect

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.pong) return;
          const frame = data as FrameData;
          setSysRunning(true);
          pushFrameToUI(frame);
        } catch { /* skip */ }
      };

      const ping = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send('ping'); }, 5000);
      
      // Store ping interval to clear it on reconnect
      (ws as any)._pingInterval = ping;
    };

    connect();

    return () => { 
      clearTimeout(reconnectTimer);
      clearInterval(alertPoll); 
      if (wsRef.current) {
        clearInterval((wsRef.current as any)._pingInterval);
        wsRef.current.close(); 
      }
    };
  }, [fetchStatus, fetchAlerts, cloudDemoMode, pushFrameToUI]);

  const effectiveRunning = cloudDemoMode ? browserRunning : sysRunning;

  const toggleSystem = async () => {
    if (cloudDemoMode) {
      if (browserRunning) {
        stopBrowserVision();
        setFrameData(null);
      } else {
        await startBrowserVision();
      }
      return;
    }

    const url = sysRunning
      ? `${API_BASE_URL}/api/system/stop`
      : `${API_BASE_URL}/api/system/start`;
    try {
      const res = await fetch(url, { method: 'POST' });
      const d = await res.json();
      setSysRunning(d.running);
    } catch { }
  };

  const detections = frameData?.detections ?? [];
  const peopleCount = detections.filter(d => d.label === 'person').length;
  const activeAlerts = alerts.filter(a => a.status !== 'resolved').length;
  const sceneLabel = frameData?.scene?.label ?? '—';
  const sceneConf = frameData?.scene?.confidence ?? 0;
  const zoneType = frameData?.zone_type ?? 'desk';

  // Zone display helpers
  const zoneLabel: Record<string, string> = {
    desk: 'Desk', overhead: 'Overhead', break_room: 'Break Room', canteen: 'Canteen'
  };
  const zoneCls: Record<string, string> = {
    desk: isDark ? 'border-cyan-500/40 text-cyan-400' : 'border-amber-300 text-amber-700',
    overhead: isDark ? 'border-purple-500/40 text-purple-400' : 'border-purple-400 text-purple-700',
    break_room: isDark ? 'border-green-500/40 text-green-400' : 'border-green-400 text-green-700',
    canteen: isDark ? 'border-orange-500/40 text-orange-400' : 'border-orange-400 text-orange-700',
  };

  return (
    <div className={`p-6 space-y-5 ${bg} min-h-full`}>

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Live Monitoring</h1>
          <p className={`text-sm ${muted} mt-0.5`}>Real-time camera feed with AI detection</p>
        </div>
        <div className="flex items-center gap-3">
          {/* Detections badge */}
          <div className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-medium ${isDark ? 'border-cyan-500/30 text-cyan-400 bg-cyan-500/10' : 'border-amber-300 text-amber-700 bg-amber-50'
            }`}>
            <Eye className="w-3 h-3" /> Detections
          </div>
          {/* Confidence badge */}
          <div className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-medium ${isDark ? 'border-cyan-500/30 text-cyan-400 bg-cyan-500/10' : 'border-amber-300 text-amber-700 bg-amber-50'
            }`}>
            <TrendingUp className="w-3 h-3" /> Confidence
          </div>
          {/* Zone badge */}
          <div className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-medium bg-transparent ${zoneCls[zoneType] ?? (isDark ? 'border-gray-500 text-gray-400' : 'border-gray-300 text-gray-600')
            }`}>
            📍 {zoneLabel[zoneType] ?? zoneType}
          </div>
          {/* WS / Browser Mode badge */}
          <div className={`flex items-center gap-1.5 text-xs px-2 py-1.5 rounded-lg border ${
            (cloudDemoMode ? browserRunning : wsConnected)
              ? isDark ? 'border-green-500/30 text-green-400' : 'border-green-400 text-green-600'
              : 'border-gray-600 text-gray-500'
            }`}>
            {(cloudDemoMode ? browserRunning : wsConnected) ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {cloudDemoMode ? (browserRunning ? 'Browser AI' : 'Demo Ready') : (wsConnected ? 'Live' : 'Offline')}
          </div>
          <button
            onClick={toggleSystem}
            disabled={!cloudDemoMode && sysRunning === null}
            className={`px-5 py-2 rounded-lg font-medium text-sm transition-all flex items-center gap-2 text-white disabled:opacity-50 ${effectiveRunning ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'
              }`}
          >
            {effectiveRunning ? <><Square className="w-4 h-4" /> Stop System</> : <><Play className="w-4 h-4" /> Start System</>}
          </button>
        </div>
      </div>

      {cloudDemoMode && (
        <div className={`flex items-start gap-3 px-4 py-3 rounded-xl border text-xs ${
          isDark
            ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-200'
            : 'bg-amber-50 border-amber-300 text-amber-900'
        }`}>
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Cloud Portfolio Demo Mode (Client-Side AI):</span>{' '}
            Clicking <b>Start System</b> requests your browser webcam locally — video never leaves your device.{' '}
            <span className="opacity-80">
              Note: Poorer camera feed quality, low lighting, or browser compression may result in lower detection accuracy compared to the full local YOLOv8n + ResNet-18 backend.
            </span>
          </div>
        </div>
      )}

      {/* ── 2-column layout ── */}
      <div className="grid grid-cols-12 gap-5">

        {/* Left: video feed */}
        <div className="col-span-8">
          <VideoFeed
            frameData={frameData}
            sysRunning={effectiveRunning}
            cloudDemoMode={cloudDemoMode}
            videoRef={videoRef}
            modelLoading={modelLoading}
            cameraError={cameraError}
          />
        </div>

        {/* Right: sidebar panels */}
        <div className="col-span-4 space-y-4">

          {/* Scene Classification */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="text-xs font-semibold uppercase tracking-wider mb-3 opacity-60">Scene Classification</h3>
            <p className="text-xl font-bold capitalize">{sceneLabel}</p>
            <div className="mt-2 mb-1 flex items-center justify-between text-xs">
              <span className={muted}>Confidence</span>
              <span className={accentCls}>{Math.round(sceneConf * 100)}%</span>
            </div>
            <div className={`w-full h-1.5 rounded-full ${isDark ? 'bg-white/10' : 'bg-gray-200'}`}>
              <div
                className={`h-1.5 rounded-full transition-all duration-500 ${isDark ? 'bg-cyan-400' : 'bg-amber-500'}`}
                style={{ width: `${Math.round(sceneConf * 100)}%` }}
              />
            </div>
            {frameData?.interaction && (
              <p className={`mt-2 text-xs ${accentCls}`}>⚡ {frameData.interaction}</p>
            )}
          </div>

          {/* Detected Objects */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="text-xs font-semibold uppercase tracking-wider mb-3 opacity-60">Detected Objects</h3>
            {detections.length === 0 ? (
              <p className={`text-xs ${muted}`}>No objects detected.</p>
            ) : (
              <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {detections.map((det, i) => (
                  <div key={`${det.id}-${i}`}>
                    <div className="flex items-center justify-between text-xs mb-0.5">
                      <span className="font-medium">
                        {det.label} <span className={`${accentCls} font-normal`}>#{det.id}</span>
                      </span>
                      <span className={muted}>{Math.round(det.confidence * 100)}%</span>
                    </div>
                    <div className={`w-full h-1 rounded-full ${isDark ? 'bg-white/10' : 'bg-gray-200'}`}>
                      <div
                        className={`h-1 rounded-full ${isDark ? 'bg-cyan-400' : 'bg-amber-500'}`}
                        style={{ width: `${Math.round(det.confidence * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* People Count */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="text-xs font-semibold uppercase tracking-wider mb-2 opacity-60">People Count</h3>
            <div className="flex items-end gap-2">
              <span className="text-4xl font-bold">{peopleCount}</span>
              <span className={`text-xs ${muted} mb-1`}>people detected</span>
            </div>
          </div>

          {/* Detection Activity chart */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="text-xs font-semibold uppercase tracking-wider mb-3 opacity-60">Activity</h3>
            <div className="h-20">
              {activity.length > 1 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={activity}>
                    <defs>
                      <linearGradient id="actGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={accent} stopOpacity={0.4} />
                        <stop offset="95%" stopColor={accent} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <Tooltip
                      contentStyle={{ background: isDark ? '#0F131D' : '#fff', border: 'none', fontSize: 10 }}
                      formatter={(v: any) => [`${v}`, 'objects']}
                      labelFormatter={(l) => `t=${l}`}
                    />
                    <Area type="monotone" dataKey="count" stroke={accent} strokeWidth={2}
                      fill="url(#actGrad)" isAnimationActive={false} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className={`h-full flex items-center justify-center text-xs ${muted}`}>Waiting…</div>
              )}
            </div>
          </div>

          {/* Recent Alerts */}
          {alerts.length > 0 && (
            <div className={`${panel} border rounded-xl p-4`}>
              <h3 className="text-xs font-semibold uppercase tracking-wider mb-3 opacity-60">
                Alerts {activeAlerts > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 text-[10px] bg-red-500/20 text-red-400 rounded-full">{activeAlerts}</span>
                )}
              </h3>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {alerts.map(a => (
                  <div key={a.id} className={`p-2 rounded-lg text-xs ${isDark ? 'bg-white/5' : 'bg-gray-50'}`}>
                    <div className="flex items-start gap-2">
                      <AlertTriangle className={`w-3 h-3 mt-0.5 shrink-0 ${a.severity === 'critical' ? 'text-red-500'
                        : a.severity === 'high' ? 'text-orange-400'
                          : 'text-yellow-400'
                        }`} />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">{a.type}</p>
                        <p className={`${muted} truncate`}>{a.message}</p>
                        <p className={`mt-0.5 ${accentCls}`}>{a.time}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

// ─── Video feed with bounding box overlays ────────────────────────────────────

function VideoFeed({
  frameData,
  sysRunning,
  cloudDemoMode,
  videoRef,
  modelLoading,
  cameraError,
}: {
  frameData: FrameData | null;
  sysRunning: boolean | null;
  cloudDemoMode: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  modelLoading: boolean;
  cameraError: string | null;
}) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const panel = isDark ? 'bg-[#0F131D] border-cyan-500/20' : 'bg-white border-amber-200';
  const muted = isDark ? 'text-gray-400' : 'text-gray-600';

  const detections = frameData?.detections ?? [];
  const peopleCount = detections.filter(d => d.label === 'person').length;

  return (
    <div className={`${panel} border rounded-xl overflow-hidden`}>

      {/* Video */}
      <div className="relative aspect-video bg-black">
        {sysRunning ? (
          <>
            {cloudDemoMode ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="absolute inset-0 w-full h-full object-contain"
              />
            ) : (
              /* MJPEG stream */
              <img
                src={`${API_BASE_URL}/stream/video`}
                alt="Live Feed"
                className="absolute inset-0 w-full h-full object-contain"
              />
            )}

            {modelLoading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-cyan-300 z-10">
                <Loader2 className="w-8 h-8 animate-spin" />
                <p className="text-xs font-medium">Loading browser vision model…</p>
              </div>
            )}

            {/* Bounding boxes — label #id conf% */}
            {frameData && detections.map((det, i) => {
              const W = frameData.frame_width;
              const H = frameData.frame_height;
              const [x1, y1, x2, y2] = det.bbox;
              const left = (x1 / W) * 100;
              const top = (y1 / H) * 100;
              const width = ((x2 - x1) / W) * 100;
              const height = ((y2 - y1) / H) * 100;
              const conf = Math.round(det.confidence * 100);

              // Priority-based border + label colors
              // 1=person → green  2=workspace → cyan/amber  3=context → blue  4=noise → gray
              const borderCls =
                det.priority === 1 ? 'border-green-400' :
                  det.priority === 2 ? (isDark ? 'border-cyan-400' : 'border-amber-500') :
                    det.priority === 3 ? 'border-blue-400' :
                      'border-gray-400';
              const labelCls =
                det.priority === 1 ? 'bg-green-500/90' :
                  det.priority === 2 ? (isDark ? 'bg-cyan-500/90' : 'bg-amber-500/90') :
                    det.priority === 3 ? 'bg-blue-500/90' :
                      'bg-gray-500/80';

              return (
                <div
                  key={`${det.id}-${i}`}
                  className={`absolute border-2 rounded pointer-events-none transition-all duration-75 ${borderCls}`}
                  style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
                >
                  <span className={`absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-semibold rounded text-white whitespace-nowrap ${labelCls}`}>
                    {det.label} #{det.id} {conf}%
                  </span>
                </div>
              );
            })}


            {/* LIVE badge */}
            <div className="absolute top-3 left-3 flex items-center gap-1.5 px-2 py-1 bg-black/60 backdrop-blur-sm rounded text-white">
              <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
              <span className="text-xs font-semibold tracking-wide">LIVE</span>
            </div>

            {/* Frame counter top-right */}
            {frameData && (
              <div className="absolute top-3 right-3 flex items-center gap-2 px-2 py-1 bg-black/60 backdrop-blur-sm rounded text-white text-xs font-mono">
                <Video className="w-3 h-3 opacity-70" />
                #{frameData.frame_id}
              </div>
            )}

            {/* Bottom bar: FPS + people count */}
            <div className="absolute bottom-3 left-3 flex items-center gap-3">
              <div className="flex items-center gap-1.5 px-2 py-1 bg-black/60 backdrop-blur-sm rounded text-white text-xs">
                <span className="opacity-70">FPS</span>
                <span className={`font-bold ${(frameData?.fps ?? 0) >= 25 ? 'text-green-400'
                  : (frameData?.fps ?? 0) >= 15 ? 'text-yellow-400'
                    : 'text-red-400'
                  }`}>
                  {frameData?.fps?.toFixed(1) ?? '—'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 px-2 py-1 bg-black/60 backdrop-blur-sm rounded text-white text-xs">
                <Users className="w-3 h-3 opacity-70" />
                <span className="font-bold">{peopleCount}</span>
              </div>
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-gray-500 px-6 text-center">
            <Camera className="w-12 h-12 opacity-30" />
            {cameraError ? (
              <p className="text-sm text-red-400 max-w-md">{cameraError}</p>
            ) : (
              <p className="text-sm">
                {!cloudDemoMode && sysRunning === null
                  ? 'Connecting…'
                  : cloudDemoMode
                    ? 'Click Start System to test with your webcam'
                    : 'System stopped — click Start System'}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Info bar */}
      <div className={`px-4 py-2.5 border-t ${isDark ? 'border-cyan-500/20' : 'border-amber-200'}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className={`w-4 h-4 ${isDark ? 'text-cyan-400' : 'text-amber-600'}`} />
            <span className="text-sm font-medium">Primary Feed</span>
          </div>
          <div className={`flex items-center gap-4 text-xs ${muted}`}>
            {frameData && (
              <span className={isDark ? 'text-cyan-400' : 'text-amber-600'}>
                Frame #{frameData.frame_id}
              </span>
            )}
            <span className="flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-green-400" />
              {detections.length} detected
            </span>
            <div className={`w-2 h-2 rounded-full ${sysRunning ? 'bg-green-400 animate-pulse' : 'bg-gray-500'}`} />
          </div>
        </div>
      </div>
    </div>
  );
}
