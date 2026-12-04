/**
 * CAVA — Analytics Page
 * Fully live: fetches from /api/analytics/* on mount and on time-range change.
 * Endpoints used:
 *   GET /api/analytics/summary?range=24h|7d|30d   → KPI cards
 *   GET /api/analytics/hourly?range=24h|7d|30d    → detections line chart
 *   GET /api/analytics/objects?range=24h|7d|30d   → top objects bar list
 *   GET /api/analytics/distribution?range=7d|30d  → scene pie chart
 *   GET /api/analytics/cameras?range=24h|7d|30d   → detections by camera bar chart
 *   GET /api/system/health                         → system performance panel
 */
import { useState, useEffect, useCallback } from 'react';
import {
  Activity, BarChart3, Camera, Target, TrendingUp, Zap,
  RefreshCw, Eye, Layers, AlertTriangle, Download, Printer,
} from 'lucide-react';
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL } from '../../config/api';

// ── Types ────────────────────────────────────────────────────────────────────
type Range = '24h' | '7d' | '30d';

interface Summary {
  total_detections:   number;
  unique_object_types: number;
  avg_confidence:     number;
  active_alerts:      number;
  cameras_active:     number;
  dominant_scene:     string;
}

interface HourlyPoint  { time: string; count: number; }
interface ObjItem      { name: string; count: number; percentage: number; color: string; }
interface SceneItem    { name: string; value: number; count: number; color: string; }
interface CamItem      { camera: string; count: number; }
interface SysHealth    { cpu: number; memory: number; storage: number; network: number; score: number; }

const API = `${API_BASE_URL}/api`;

// ── Helpers ──────────────────────────────────────────────────────────────────
function fmt(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000)     return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

async function api<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

// ── Main component ────────────────────────────────────────────────────────────
export default function Analytics() {
  const { theme } = useTheme();
  const isDark      = theme === 'dark';
  const panel       = isDark ? 'bg-[#0F131D] border-cyan-500/20'     : 'bg-white border-amber-200';
  const muted       = isDark ? 'text-gray-400'                        : 'text-gray-500';
  const accent      = isDark ? 'text-cyan-400'                        : 'text-amber-600';
  const accentBg    = isDark ? 'bg-cyan-500/20 text-cyan-400'         : 'bg-amber-100 text-amber-700';
  const gridColor   = isDark ? '#1F2937'                              : '#E5E7EB';
  const axisColor   = isDark ? '#6B7280'                              : '#9CA3AF';
  const primaryColor = isDark ? '#06B6D4'                             : '#D97706';
  const tooltipBg   = isDark ? '#0F131D'                              : '#FFFFFF';

  const [range,   setRange]   = useState<Range>('24h');
  const [loading, setLoading] = useState(true);

  const [summary,  setSummary]  = useState<Summary | null>(null);
  const [hourly,   setHourly]   = useState<HourlyPoint[]>([]);
  const [objects,  setObjects]  = useState<ObjItem[]>([]);
  const [scenes,   setScenes]   = useState<SceneItem[]>([]);
  const [cameras,  setCameras]  = useState<CamItem[]>([]);
  const [sysHealth, setSysHealth] = useState<SysHealth | null>(null);
  const [lastFetch, setLastFetch] = useState<Date>(new Date());

  const fetchAll = useCallback(async (r: Range) => {
    setLoading(true);
    try {
      const [sum, hrly, objs, dist, cams, sys] = await Promise.all([
        api<Summary>(`/analytics/summary?range=${r}`),
        api<HourlyPoint[]>(`/analytics/hourly?range=${r}`),
        api<ObjItem[]>(`/analytics/objects?range=${r}`),
        api<SceneItem[]>(`/analytics/distribution?range=${r}`),
        api<CamItem[]>(`/analytics/cameras?range=${r}`),
        api<SysHealth>(`/system/health`),
      ]);
      setSummary(sum);
      setHourly(hrly);
      setObjects(objs);
      setScenes(dist);
      setCameras(cams);
      setSysHealth(sys);
      setLastFetch(new Date());
    } catch (e) {
      console.error('[Analytics] fetch error', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(range); }, [range, fetchAll]);

  // ── Export Function Removed per user request ──────────────────────────────

  // ── KPI cards ─────────────────────────────────────────────────────────────
  const kpis = [
    {
      icon: <Activity className="w-4 h-4" />,
      label: 'Total Detections',
      value: summary ? fmt(summary.total_detections) : '—',
      sub: range === '24h' ? 'last 24 hours' : range === '7d' ? 'last 7 days' : 'last 30 days',
    },
    {
      icon: <Camera className="w-4 h-4" />,
      label: 'Cameras Online',
      value: summary ? String(summary.cameras_active) : '—',
      sub: 'currently active',
    },
    {
      icon: <Target className="w-4 h-4" />,
      label: 'Avg Confidence',
      value: summary ? `${summary.avg_confidence}%` : '—',
      sub: 'detection accuracy',
    },
    {
      icon: <Eye className="w-4 h-4" />,
      label: 'Object Types',
      value: summary ? String(summary.unique_object_types) : '—',
      sub: 'unique classes',
    },
    {
      icon: <AlertTriangle className="w-4 h-4" />,
      label: 'Active Alerts',
      value: summary ? String(summary.active_alerts) : '—',
      sub: 'unresolved',
    },
    {
      icon: <Layers className="w-4 h-4" />,
      label: 'Dominant Scene',
      value: summary ? (summary.dominant_scene || 'N/A') : '—',
      sub: 'most frequent',
      capitalize: true,
    },
  ];

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className={`p-8 space-y-6 min-h-screen ${isDark ? 'bg-[#05050A]' : 'bg-[#FFFBF5]'}`}>
      <style>{`
        @media print {
          @page { size: landscape; margin: 1cm; }
        }
      `}</style>

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Analytics</h1>
          <p className={`${muted} mt-1 text-sm`}>
            Comprehensive system analytics and insights
            <span className={`ml-3 text-xs ${muted}`}>
              Updated {lastFetch.toLocaleTimeString()}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Time range buttons */}
          {(['24h', '7d', '30d'] as Range[]).map(r => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`print:hidden px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                range === r
                  ? isDark
                    ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40'
                    : 'bg-amber-100 text-amber-700 border border-amber-300'
                  : isDark
                    ? 'bg-white/5 hover:bg-white/10 text-gray-400'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-600'
              }`}
            >
              {r === '24h' ? 'Last 24h' : r === '7d' ? 'Last 7d' : 'Last 30d'}
            </button>
          ))}
          {/* Actions */}
          <div className="flex items-center gap-2 print:hidden">
            <button
              onClick={() => window.print()}
              disabled={loading}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                isDark
                  ? 'bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-300'
              }`}
              title="Save as PDF"
            >
              <Printer className="w-4 h-4" />
              Save PDF
            </button>

            <button
              onClick={() => fetchAll(range)}
              disabled={loading}
              className={`p-2 rounded-lg transition-all ${
                isDark ? 'bg-white/5 hover:bg-white/10' : 'bg-gray-100 hover:bg-gray-200'
              }`}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* ── KPI row ── */}
      <div className="grid grid-cols-6 gap-4">
        {kpis.map(kpi => (
          <div
            key={kpi.label}
            className={`${panel} border rounded-xl p-4 bg-gradient-to-br ${
              isDark
                ? 'from-cyan-500/5 to-blue-500/5'
                : 'from-amber-500/5 to-orange-500/5'
            }`}
          >
            <div className={`inline-flex p-1.5 rounded-lg mb-2 ${accentBg}`}>
              {kpi.icon}
            </div>
            <p className={`text-xl font-bold ${kpi.capitalize ? 'capitalize' : ''}`}>
              {loading ? <span className="animate-pulse">…</span> : kpi.value}
            </p>
            <p className={`text-xs ${muted} mt-0.5`}>{kpi.label}</p>
            <p className={`text-[10px] ${muted} opacity-70`}>{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* ── Row 1: Line chart (detections over time) + Scene Pie + Camera Bar ── */}
      <div className="grid grid-cols-12 gap-6">

        {/* Detections over time — large chart */}
        <div className={`col-span-6 ${panel} border rounded-xl p-6`}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold">Detections Over Time</h3>
            <span className={`text-xs ${muted}`}>
              {range === '24h' ? 'Hourly buckets' : 'Daily buckets'}
            </span>
          </div>
          {loading ? (
            <div className={`h-52 flex items-center justify-center ${muted} text-sm animate-pulse`}>
              Loading…
            </div>
          ) : hourly.length === 0 ? (
            <div className={`h-52 flex items-center justify-center ${muted} text-sm`}>
              No detection data in this range
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={210}>
              <LineChart data={hourly}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  dataKey="time"
                  stroke={axisColor}
                  style={{ fontSize: '11px' }}
                  interval={range === '24h' ? 1 : 0}
                  tickFormatter={v => {
                    if (range !== '24h') return v;
                    const h = parseInt(v.split(':')[0], 10);
                    return h % 4 === 0 ? v : '';
                  }}
                />
                <YAxis stroke={axisColor} style={{ fontSize: '11px' }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: tooltipBg, border: `1px solid ${primaryColor}`, borderRadius: '8px', fontSize: 11 }}
                  formatter={(v: number) => [v, 'Detections']}
                />
                <Line
                  type="monotone"
                  dataKey="count"
                  stroke={primaryColor}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, fill: primaryColor }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Scene Distribution — pie */}
        <div className={`col-span-3 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4">Scene Distribution</h3>
          {loading ? (
            <div className={`h-40 flex items-center justify-center ${muted} text-sm animate-pulse`}>Loading…</div>
          ) : scenes.length === 0 ? (
            <div className={`h-40 flex items-center justify-center ${muted} text-sm`}>No scene data</div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={140}>
                <PieChart>
                  <Pie
                    data={scenes}
                    cx="50%" cy="50%"
                    innerRadius={40} outerRadius={62}
                    paddingAngle={2}
                    dataKey="value"
                  >
                    {scenes.map((s, i) => (
                      <Cell key={i} fill={s.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ backgroundColor: tooltipBg, border: 'none', fontSize: 11 }}
                    formatter={(v: number, _: string, p: any) => [`${v}% (${p.payload.count})`, p.payload.name]}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-2 space-y-1.5">
                {scenes.map(s => (
                  <div key={s.name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded" style={{ backgroundColor: s.color }} />
                      <span className={`capitalize ${muted}`}>{s.name}</span>
                    </div>
                    <span className={accent}>{s.value}%</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Detections by Camera — bar */}
        <div className={`col-span-3 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4">Detections by Camera</h3>
          {loading ? (
            <div className={`h-52 flex items-center justify-center ${muted} text-sm animate-pulse`}>Loading…</div>
          ) : cameras.length === 0 ? (
            <div className={`h-52 flex items-center justify-center ${muted} text-sm`}>No camera data</div>
          ) : (
            <ResponsiveContainer width="100%" height={210}>
              <BarChart data={cameras} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis type="number" stroke={axisColor} style={{ fontSize: '10px' }} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="camera"
                  stroke={axisColor}
                  style={{ fontSize: '10px' }}
                  width={90}
                  tickFormatter={v => v.length > 12 ? v.slice(0, 12) + '…' : v}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: tooltipBg, border: 'none', fontSize: 11 }}
                  formatter={(v: number) => [v, 'Detections']}
                />
                <Bar dataKey="count" fill={primaryColor} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* ── Row 2: Top Objects + System Performance ── */}
      <div className="grid grid-cols-12 gap-6">

        {/* Top Detected Objects */}
        <div className={`col-span-9 ${panel} border rounded-xl p-6`}>
          <div className="flex items-center justify-between mb-5">
            <h3 className="font-semibold">Top Detected Objects</h3>
            <span className={`text-xs ${muted}`}>{objects.length} object types</span>
          </div>
          {loading ? (
            <div className={`h-40 flex items-center justify-center ${muted} text-sm animate-pulse`}>Loading…</div>
          ) : objects.length === 0 ? (
            <div className={`h-40 flex items-center justify-center ${muted} text-sm`}>No detection data in this range</div>
          ) : (
            <div className="space-y-3">
              {objects.map((obj, idx) => (
                <div key={obj.name} className="flex items-center gap-4">
                  <div className="w-7 text-right">
                    <span className={`text-sm font-bold ${muted}`}>#{idx + 1}</span>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-sm font-medium capitalize">{obj.name}</span>
                      <span className={`text-xs ${muted}`}>{obj.count.toLocaleString()} detections</span>
                    </div>
                    <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-gray-200'}`}>
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${obj.percentage}%`,
                          backgroundColor: obj.color,
                        }}
                      />
                    </div>
                  </div>
                  <div className="w-12 text-right">
                    <span className="text-sm font-medium" style={{ color: obj.color }}>
                      {obj.percentage}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* System Performance */}
        <div className={`col-span-3 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4">System Performance</h3>
          {loading || !sysHealth ? (
            <div className={`space-y-4 animate-pulse`}>
              {[1, 2, 3, 4].map(i => (
                <div key={i} className={`h-8 rounded ${isDark ? 'bg-white/5' : 'bg-gray-100'}`} />
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {([
                { label: 'CPU',     value: sysHealth.cpu,     color: sysHealth.cpu > 80 ? '#EF4444' : primaryColor },
                { label: 'Memory',  value: sysHealth.memory,  color: sysHealth.memory > 85 ? '#F97316' : primaryColor },
                { label: 'Storage', value: sysHealth.storage, color: sysHealth.storage > 90 ? '#EF4444' : primaryColor },
                { label: 'Network', value: sysHealth.network, color: primaryColor },
              ] as const).map(item => (
                <div key={item.label}>
                  <div className="flex items-center justify-between text-sm mb-1.5">
                    <span className={muted}>{item.label}</span>
                    <span style={{ color: item.color }}>{item.value}%</span>
                  </div>
                  <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-gray-200'}`}>
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${Math.min(item.value, 100)}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              ))}

              {/* Health score */}
              <div className={`mt-4 p-3 rounded-lg border ${
                sysHealth.score > 80
                  ? isDark ? 'bg-green-500/10 border-green-500/30' : 'bg-green-50 border-green-300'
                  : sysHealth.score > 60
                    ? isDark ? 'bg-yellow-500/10 border-yellow-500/30' : 'bg-yellow-50 border-yellow-300'
                    : isDark ? 'bg-red-500/10 border-red-500/30' : 'bg-red-50 border-red-300'
              }`}>
                <div className={`flex items-center gap-2 text-sm ${
                  sysHealth.score > 80 ? 'text-green-400'
                  : sysHealth.score > 60 ? 'text-yellow-400'
                  : 'text-red-400'
                }`}>
                  <Zap className="w-4 h-4" />
                  <span className="font-medium">
                    Health Score: {sysHealth.score}%
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
