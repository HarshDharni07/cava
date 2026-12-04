import { useEffect, useState, useCallback, useRef } from 'react';
import { Activity, AlertTriangle, Eye, TrendingUp, RefreshCw, Clock, Zap, Radio, ChevronLeft, ChevronRight } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid } from 'recharts';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL, WS_BASE_URL } from '../../config/api';

const API = `${API_BASE_URL}/api`;
const WS = `${WS_BASE_URL}/ws/live`;

// ── Scene metadata ────────────────────────────────────────────────────────────
const SCENE_META: Record<string, { label: string; color: string; icon: string; bg: string }> = {
  workspace: { label: 'Workspace', color: '#06B6D4', icon: '💻', bg: 'from-cyan-500/20 to-cyan-500/5' },
  meeting:   { label: 'Meeting',   color: '#3B82F6', icon: '🤝', bg: 'from-blue-500/20 to-blue-500/5'  },
  home:      { label: 'Home',      color: '#8B5CF6', icon: '🏠', bg: 'from-violet-500/20 to-violet-500/5' },
  public:    { label: 'Public',    color: '#F59E0B', icon: '🌐', bg: 'from-amber-500/20 to-amber-500/5' },
  break:     { label: 'Break',     color: '#22C55E', icon: '☕', bg: 'from-green-500/20 to-green-500/5'  },
  other:     { label: 'Other',     color: '#6B7280', icon: '📍', bg: 'from-gray-500/20 to-gray-500/5'   },
  unknown:   { label: 'Unknown',   color: '#6B7280', icon: '❓', bg: 'from-gray-500/20 to-gray-500/5'   },
};
function sm(label: string) {
  return SCENE_META[(label ?? '').toLowerCase()] ?? SCENE_META.unknown;
}

// ── Relative time ─────────────────────────────────────────────────────────────
function relTime(iso: string | null): string {
  if (!iso) return '—';
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 10)  return 'just now';
  if (s < 60)  return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60)  return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-white/10 rounded ${className}`} />;
}

// ── Main ──────────────────────────────────────────────────────────────────────
export default function SceneUnderstanding() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const bg    = isDark ? 'bg-[#05050A]'                    : 'bg-[#FFFBF5]';
  const panel = isDark ? 'bg-[#0F131D] border-cyan-500/20'  : 'bg-white border-amber-200';
  const muted = isDark ? 'text-gray-400'                   : 'text-gray-600';
  const accent = isDark ? 'text-cyan-400'                  : 'text-amber-600';
  const gridColor = isDark ? '#1F2937' : '#E5E7EB';
  const axisColor = isDark ? '#6B7280' : '#9CA3AF';

  // ── State ──────────────────────────────────────────────────────────────────
  const [live,      setLive]      = useState<any>(null);
  const [wsOk,      setWsOk]      = useState(false);
  const [range,     setRange]     = useState<'24h'|'7d'|'30d'>('24h');
  const [scenes,    setScenes]    = useState<any[]>([]);
  const [sceneTotal, setSceneTotal] = useState(0);
  const [scenePage,  setScenePage]  = useState(1);
  const SCENE_PER_PAGE = 10;
  const [stats,     setStats]     = useState<any>(null);
  const [dist,      setDist]      = useState<any[]>([]);
  const [hourly,    setHourly]    = useState<any[]>([]);
  const [loadInit,  setLoadInit]  = useState(true);
  const [lastFetch, setLastFetch] = useState<Date | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // ── WebSocket — live current scene ─────────────────────────────────────────
  useEffect(() => {
    let reconnectTimer: ReturnType<typeof setTimeout>;

    const connect = () => {
      const ws = new WebSocket(WS);
      wsRef.current = ws;

      ws.onopen = () => setWsOk(true);
      ws.onclose = () => {
        setWsOk(false);
        reconnectTimer = setTimeout(connect, 3000); // auto-reconnect
      };
      ws.onerror = () => ws.close();
      ws.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.scene) {
            setLive({
              label:       data.scene.label ?? 'unknown',
              confidence:  Math.round((data.scene.confidence ?? 0) * 100),
              interaction: data.interaction ?? null,
              detections:  (data.detections ?? []).map((d: any) => d.label),
              fps:         data.fps ?? 0,
            });
          }
        } catch {}
      };
    };

    connect();
    return () => {
      clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  // ── REST — DB-backed panels (every 8s — these are slower to change) ────────
  const loadScenes = useCallback(async (page: number) => {
    const safe = async (url: string, fallback: any) => {
      try {
        const r = await fetch(url);
        if (!r.ok) { console.warn(`[Scene] ${url} → ${r.status}`); return fallback; }
        return await r.json();
      } catch (e) {
        console.warn(`[Scene] fetch failed: ${url}`, e);
        return fallback;
      }
    };
    const data = await safe(`${API}/scenes/recent?page=${page}&limit=${SCENE_PER_PAGE}`, null);
    if (data) {
      setScenes(Array.isArray(data.items) ? data.items : []);
      setSceneTotal(data.total ?? 0);
    }
  }, []);

  const loadDb = useCallback(async (r: '24h'|'7d'|'30d', isInit = false) => {
    const safe = async (url: string, fallback: any) => {
      try {
        const res = await fetch(url);
        if (!res.ok) { console.warn(`[Scene] ${url} → ${res.status}`); return fallback; }
        return await res.json();
      } catch (e) {
        console.warn(`[Scene] fetch failed: ${url}`, e);
        return fallback;
      }
    };

    const [st, d, h] = await Promise.all([
      safe(`${API}/scenes/stats`,                     null),
      safe(`${API}/analytics/distribution?range=${r}`, []),
      safe(`${API}/analytics/hourly?range=${r}`,        []),
    ]);

    setStats(st);
    setDist(Array.isArray(d) ? d : []);
    setHourly(Array.isArray(h) ? h : []);
    setLastFetch(new Date());

    if (isInit) setLoadInit(false);
  }, []);

  useEffect(() => {
    loadDb(range, true);
    loadScenes(1);
    const id = setInterval(() => { loadDb(range, false); loadScenes(scenePage); }, 8000);
    return () => clearInterval(id);
  }, [range, loadDb, loadScenes]);

  // Re-fetch scenes whenever the page changes
  useEffect(() => {
    loadScenes(scenePage);
  }, [scenePage, loadScenes]);

  const totalScenePages = Math.max(1, Math.ceil(sceneTotal / SCENE_PER_PAGE));

  const liveMeta = sm(live?.label ?? 'unknown');

  return (
    <div className={`p-8 space-y-6 ${bg}`}>

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Scene Understanding</h1>
          <p className={`${muted} mt-1`}>Real-time environment analysis and scene classification</p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {/* WS status badge */}
          <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
            wsOk
              ? 'bg-green-500/10 border-green-500/30 text-green-400'
              : 'bg-red-500/10 border-red-500/30 text-red-400'
          }`}>
            <div className={`w-1.5 h-1.5 rounded-full ${wsOk ? 'bg-green-400 animate-pulse' : 'bg-red-400'}`} />
            {wsOk ? 'Live' : 'Disconnected'}
          </div>
          {/* Range selector */}
          <div className={`flex items-center rounded-lg border p-0.5 gap-0.5 ${
            isDark ? 'border-cyan-500/20 bg-white/5' : 'border-amber-200 bg-amber-50'
          }`}>
            {(['24h', '7d', '30d'] as const).map(r => (
              <button key={r} onClick={() => setRange(r)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-all ${
                  range === r
                    ? isDark ? 'bg-cyan-500/30 text-cyan-300' : 'bg-amber-200 text-amber-800'
                    : isDark ? 'text-gray-400 hover:text-gray-200' : 'text-gray-500 hover:text-gray-700'
                }`}>
                {r === '24h' ? 'Last 24h' : r === '7d' ? 'Last 7d' : 'Last 30d'}
              </button>
            ))}
          </div>
          {lastFetch && <span className={`text-xs ${muted}`}>DB {lastFetch.toLocaleTimeString()}</span>}
          <button onClick={() => loadDb(range, false)} title="Refresh"
            className="p-1 rounded hover:bg-white/10 transition-colors">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ── Live "Currently Seeing" panel ── */}
      <div className={`rounded-2xl border p-6 bg-gradient-to-br ${liveMeta.bg} ${
        isDark ? 'border-white/10' : 'border-gray-200'
      } relative overflow-hidden`}>
        {/* Ambient glow */}
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: `radial-gradient(ellipse at 20% 50%, ${liveMeta.color}15, transparent 60%)` }} />

        <div className="relative flex items-center gap-6">
          {/* Big icon */}
          <div className="flex-shrink-0 w-24 h-24 rounded-2xl flex items-center justify-center text-5xl"
            style={{ backgroundColor: `${liveMeta.color}20`, border: `1px solid ${liveMeta.color}40` }}>
            {liveMeta.icon}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full"
                style={{ backgroundColor: `${liveMeta.color}25`, color: liveMeta.color }}>
                <Radio className="w-3 h-3" />
                LIVE
              </div>
              {live?.fps > 0 && (
                <span className={`text-xs ${muted}`}>{live.fps} fps</span>
              )}
            </div>

            <h2 className="text-4xl font-bold mb-1" style={{ color: liveMeta.color }}>
              {live ? liveMeta.label : '—'}
            </h2>

            <div className="flex items-center gap-4 text-sm">
              <span className={muted}>
                Confidence: <strong className="text-white">{live?.confidence ?? 0}%</strong>
              </span>
              {live?.interaction && (
                <span className={muted}>
                  Activity: <strong className="text-white">{live.interaction}</strong>
                </span>
              )}
            </div>

            {/* Detected objects */}
            {live?.detections?.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {[...new Set<string>(live.detections)].map((label: string) => (
                  <span key={label} className="text-xs px-2 py-0.5 rounded-full capitalize"
                    style={{ backgroundColor: `${liveMeta.color}20`, color: liveMeta.color,
                             border: `1px solid ${liveMeta.color}40` }}>
                    {label}
                  </span>
                ))}
              </div>
            )}

            {!live && !wsOk && (
              <p className={`text-sm ${muted} mt-2`}>
                {wsOk ? 'Waiting for first frame…' : 'Pipeline not running — click Start System to begin.'}
              </p>
            )}
          </div>

          {/* Confidence arc */}
          <div className="flex-shrink-0 flex flex-col items-center gap-1">
            <div className="relative w-20 h-20">
              <svg viewBox="0 0 80 80" className="w-full h-full -rotate-90">
                <circle cx="40" cy="40" r="32" fill="none" stroke={`${liveMeta.color}20`} strokeWidth="6" />
                <circle cx="40" cy="40" r="32" fill="none"
                  stroke={liveMeta.color} strokeWidth="6"
                  strokeDasharray={`${2 * Math.PI * 32}`}
                  strokeDashoffset={`${2 * Math.PI * 32 * (1 - (live?.confidence ?? 0) / 100)}`}
                  strokeLinecap="round"
                  style={{ transition: 'stroke-dashoffset 0.5s ease' }}
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-lg font-bold">{live?.confidence ?? 0}%</span>
              </div>
            </div>
            <span className={`text-xs ${muted}`}>confidence</span>
          </div>
        </div>
      </div>

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-4 gap-4">
        <KPICard icon={<Eye className="w-5 h-5" />}
          label="Distinct Scene Types Today"
          value={loadInit ? null : String(stats?.distinct_scenes ?? '—')} />
        <KPICard icon={<Activity className="w-5 h-5" />}
          label="Scene Snapshots Today"
          value={loadInit ? null : (stats?.analyzed_today ?? 0).toLocaleString()} />
        <KPICard icon={<TrendingUp className="w-5 h-5" />}
          label="Avg Classification Confidence"
          value={loadInit ? null : stats?.avg_confidence ? `${stats.avg_confidence}%` : '—'} />
        <KPICard icon={<AlertTriangle className="w-5 h-5" />}
          label="Scene Transitions Today"
          value={loadInit ? null : String(stats?.scene_changes ?? '—')} />
      </div>

      {/* ── Middle row: Distribution + Hourly activity ── */}
      <div className="grid grid-cols-12 gap-6">

        {/* Scene Distribution Pie */}
        <div className={`col-span-4 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4">
            Scene Distribution
            <span className={`ml-2 text-xs font-normal ${muted}`}>
              {range === '24h' ? '24h' : range === '7d' ? '7 days' : '30 days'}
            </span>
          </h3>
          {loadInit ? (
            <Skeleton className="h-[200px] w-full" />
          ) : dist.length === 0 ? (
            <div className={`h-[200px] flex items-center justify-center text-sm ${muted}`}>No data yet</div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={160}>
                <PieChart>
                  <Pie
                    data={dist}
                    cx="50%" cy="50%"
                    innerRadius={45} outerRadius={70}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {dist.map((entry: any, i: number) => (
                      <Cell key={`cell-${i}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: any, _: any, props: any) => [`${v}% — ${props?.payload?.count ?? ''} snapshots`, props?.payload?.name ?? '']}
                    contentStyle={{ backgroundColor: isDark ? '#0F131D' : '#fff',
                      border: `1px solid ${isDark ? '#06B6D4' : '#D97706'}`, borderRadius: 8, fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-2 space-y-2">
                {dist.map((item: any) => (
                  <div key={item.name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded" style={{ backgroundColor: item.color }} />
                      <span className={`${muted} capitalize`}>{item.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className={`h-1.5 rounded-full w-16 overflow-hidden ${isDark ? 'bg-white/10' : 'bg-gray-100'}`}>
                        <div className="h-full rounded-full" style={{ width: `${item.value}%`, backgroundColor: item.color }} />
                      </div>
                      <span className={muted}>{item.value}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Activity chart */}
        <div className={`col-span-5 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4">
            Activity Over Time
            <span className={`ml-2 text-xs font-normal ${muted}`}>
              {range === '24h' ? '(last 24h, hourly)' : range === '7d' ? '(last 7d, daily)' : '(last 30d, daily)'}
            </span>
          </h3>
          {loadInit ? (
            <Skeleton className="h-[200px] w-full" />
          ) : hourly.length === 0 ? (
            <div className={`h-[200px] flex items-center justify-center text-sm ${muted}`}>No data yet</div>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={hourly} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorAct" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor={isDark ? '#06B6D4' : '#D97706'} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={isDark ? '#06B6D4' : '#D97706'} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="hour" stroke={axisColor} style={{ fontSize: 10 }} />
                <YAxis stroke={axisColor} style={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ backgroundColor: isDark ? '#0F131D' : '#fff',
                  border: `1px solid ${isDark ? '#06B6D4' : '#D97706'}`, borderRadius: 8, fontSize: 11 }} />
                <Area type="monotone" dataKey="interactions" stroke={isDark ? '#06B6D4' : '#D97706'} strokeWidth={2} fill="url(#colorAct)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Live Insights */}
        <div className={`col-span-3 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4 flex items-center gap-2">
            <Zap className={`w-4 h-4 ${accent}`} />
            Scene Insights
          </h3>
          {loadInit ? (
            <div className="space-y-2">{[1,2,3,4].map(i => <Skeleton key={i} className="h-12" />)}</div>
          ) : (
            <div className="space-y-2">
              {(stats?.insights ?? ['No data yet']).map((insight: string, idx: number) => (
                <div key={idx} className={`flex items-start gap-2 p-2 rounded-lg text-xs ${
                  isDark ? 'bg-white/5' : 'bg-gray-50'
                }`}>
                  <TrendingUp className={`w-3 h-3 mt-0.5 shrink-0 ${accent}`} />
                  <p className="leading-relaxed">{insight}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Scene Transition Log ── */}
      <div className={`${panel} border rounded-xl overflow-hidden`}>
        <div className={`p-4 border-b ${isDark ? 'border-white/5' : 'border-gray-100'} flex items-center justify-between`}>
          <h3 className="font-semibold">Scene Transition Log</h3>
          <div className="flex items-center gap-3">
            <span className={`text-xs ${muted}`}>
              {sceneTotal > 0 ? `${sceneTotal} transitions today` : "Today's scene changes only"}
            </span>
          </div>
        </div>

        {loadInit ? (
          <div className="p-4 space-y-2">{[1,2,3].map(i => <Skeleton key={i} className="h-14" />)}</div>
        ) : scenes.length === 0 ? (
          <div className={`py-12 text-center text-sm ${muted}`}>
            No scene transitions recorded yet today.
          </div>
        ) : (
          <div className={`divide-y ${isDark ? 'divide-white/5' : 'divide-gray-100'}`}>
            {scenes.map((scene: any, idx: number) => {
              const meta = sm(scene.label);
              const conf = scene.confidence ?? 0;
              return (
                <div key={scene.id} className={`flex items-center gap-4 px-4 py-3 transition-colors ${
                  isDark ? 'hover:bg-white/5' : 'hover:bg-gray-50'
                } ${idx === 0 && scenePage === 1 ? (isDark ? 'bg-cyan-500/5' : 'bg-amber-50') : ''}`}>
                  {/* Icon */}
                  <span className="text-2xl flex-shrink-0">{meta.icon}</span>

                  {/* Label + badge */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold capitalize" style={{ color: meta.color }}>
                        {meta.label}
                      </span>
                      {idx === 0 && scenePage === 1 && (
                        <span className="text-xs px-1.5 py-0.5 rounded-full bg-green-500/20 text-green-400">
                          Most recent
                        </span>
                      )}
                      {scene.environment && (
                        <span className={`text-xs px-1.5 py-0.5 rounded-full capitalize ${
                          isDark ? 'bg-white/5 text-gray-400' : 'bg-gray-100 text-gray-500'
                        }`}>{scene.environment}</span>
                      )}
                    </div>
                    <p className={`text-xs mt-0.5 ${muted}`}>
                      {scene.object_count} objects detected
                    </p>
                  </div>

                  {/* Confidence bar */}
                  <div className="w-24 flex flex-col gap-1">
                    <div className={`h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-gray-200'}`}>
                      <div className="h-full rounded-full transition-all"
                        style={{ width: `${Math.min(conf, 100)}%`, backgroundColor: meta.color }} />
                    </div>
                    <span className={`text-xs ${muted}`}>{conf}% conf.</span>
                  </div>

                  {/* Time */}
                  <div className={`text-right text-xs ${muted} w-20 flex-shrink-0`}>
                    <div className="flex items-center justify-end gap-1">
                      <Clock className="w-3 h-3" />
                      {relTime(scene.detected_at)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── Pagination controls ── */}
        {!loadInit && sceneTotal > SCENE_PER_PAGE && (
          <div className={`flex items-center justify-between px-4 py-3 border-t ${
            isDark ? 'border-white/5' : 'border-gray-100'
          }`}>
            <span className={`text-xs ${muted}`}>
              Page {scenePage} of {totalScenePages} &mdash; {sceneTotal} transitions
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setScenePage(p => Math.max(1, p - 1))}
                disabled={scenePage <= 1}
                className={`p-1.5 rounded-lg transition-colors disabled:opacity-30 ${
                  isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100'
                }`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              {Array.from({ length: Math.min(totalScenePages, 5) }, (_, i) => {
                // Show pages around current page
                const half = 2;
                let start = Math.max(1, scenePage - half);
                const end = Math.min(totalScenePages, start + 4);
                start = Math.max(1, end - 4);
                const pg = start + i;
                if (pg > totalScenePages) return null;
                return (
                  <button
                    key={pg}
                    onClick={() => setScenePage(pg)}
                    className={`w-7 h-7 text-xs rounded-lg transition-colors ${
                      pg === scenePage
                        ? (isDark ? 'bg-cyan-500/30 text-cyan-400 font-bold' : 'bg-amber-500/20 text-amber-700 font-bold')
                        : (isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100')
                    }`}
                  >
                    {pg}
                  </button>
                );
              })}
              <button
                onClick={() => setScenePage(p => Math.min(totalScenePages, p + 1))}
                disabled={scenePage >= totalScenePages}
                className={`p-1.5 rounded-lg transition-colors disabled:opacity-30 ${
                  isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

    </div>
  );
}

// ── KPI Card ──────────────────────────────────────────────────────────────────
function KPICard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string | null }) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const grad   = isDark ? 'from-cyan-500/10 to-blue-500/10 border-cyan-500/30' : 'from-amber-500/10 to-orange-500/10 border-amber-300';
  const iconBg = isDark ? 'bg-cyan-500/20 text-cyan-400' : 'bg-amber-100 text-amber-700';
  const muted  = isDark ? 'text-gray-400' : 'text-gray-600';

  return (
    <div className={`bg-gradient-to-br ${grad} border rounded-xl p-4`}>
      <div className="flex items-start justify-between mb-3">
        <div className={`p-2 rounded-lg ${iconBg}`}>{icon}</div>
      </div>
      {value === null
        ? <div className="h-8 w-20 animate-pulse bg-white/10 rounded mb-1" />
        : <p className="text-2xl font-bold mb-1">{value}</p>
      }
      <p className={`text-xs ${muted}`}>{label}</p>
    </div>
  );
}
