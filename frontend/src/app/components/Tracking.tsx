import { useEffect, useState, useCallback } from 'react';
import { Activity, Clock, Target, TrendingUp, RefreshCw } from 'lucide-react';
import {
  LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL } from '../../config/api';

const API = `${API_BASE_URL}/api`;

// CAVA-specific type colours (consistent with other pages)
const TYPE_COLORS: Record<string, string> = {
  person:       '#06B6D4',
  laptop:       '#3B82F6',
  keyboard:     '#8B5CF6',
  monitor:      '#6366F1',
  mouse:        '#EC4899',
  bottle:       '#22C55E',
  cup:          '#14B8A6',
  chair:        '#F59E0B',
  'cell phone': '#F97316',
  book:         '#84CC16',
  unknown:      '#6B7280',
};
function typeColor(name: string) {
  return TYPE_COLORS[name?.toLowerCase()] ?? '#6B7280';
}

function fmtDuration(secs: number): string {
  if (!secs) return '0s';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-white/10 rounded ${className}`} />;
}

export default function Tracking() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const bg        = isDark ? 'bg-[#05050A]'                  : 'bg-[#FFFBF5]';
  const panel     = isDark ? 'bg-[#0F131D] border-cyan-500/20' : 'bg-white border-amber-200';
  const muted     = isDark ? 'text-gray-400'                 : 'text-gray-600';
  const gridColor = isDark ? '#1F2937'                       : '#E5E7EB';
  const axisColor = isDark ? '#6B7280'                       : '#9CA3AF';
  const primary   = isDark ? '#06B6D4'                       : '#D97706';
  const divider   = isDark ? 'divide-white/5'                : 'divide-gray-100';

  const [data,      setData]      = useState<any>(null);
  const [selected,  setSelected]  = useState<any>(null);  // clicked track for details panel
  const [loading,   setLoading]   = useState(true);
  const [lastFetch, setLastFetch] = useState<Date | null>(null);

  const load = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    try {
      const d = await fetch(`${API}/tracking/summary`).then(r => r.json());
      setData(d);
      // Auto-select the first active track if nothing selected
      if (!selected && d?.active_tracks?.length) setSelected(d.active_tracks[0]);
      setLastFetch(new Date());
    } catch (e) {
      console.error('[Tracking] fetch error', e);
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    load(true);
    const id = setInterval(() => load(false), 5000);
    return () => clearInterval(id);
  }, [load]);

  const kpi          = data?.kpi ?? {};
  const timeChart    = data?.tracking_over_time ?? [];
  const typePie      = (data?.tracker_types ?? []).map((t: any) => ({
    ...t, color: typeColor(t.name),
  }));
  const activeTracks = data?.active_tracks ?? [];

  return (
    <div className={`p-8 space-y-6 ${bg}`}>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Tracking</h1>
          <p className={`${muted} mt-1`}>Object tracking and trajectory analysis</p>
        </div>
        <div className="flex items-center gap-3 text-sm text-gray-400">
          {lastFetch && <span className={muted}>Updated {lastFetch.toLocaleTimeString()}</span>}
          <button onClick={() => load(false)} title="Refresh"
            className="p-1.5 rounded-lg hover:bg-white/10 transition-colors">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-4 gap-4">
        <KPICard icon={<Target className="w-5 h-5" />}
          label="Active Tracks (10 min)"
          value={loading ? null : String(kpi.active_count ?? '—')} />
        <KPICard icon={<Activity className="w-5 h-5" />}
          label="Unique Tracks Today"
          value={loading ? null : (kpi.total_today ?? 0).toLocaleString()} />
        <KPICard icon={<Clock className="w-5 h-5" />}
          label="Avg Track Duration"
          value={loading ? null : kpi.avg_duration ?? '—'} />
        <KPICard icon={<TrendingUp className="w-5 h-5" />}
          label="Avg Track Confidence"
          value={loading ? null : kpi.track_accuracy ?? '—'} />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-12 gap-6">

        {/* Tracking Over Time Line Chart */}
        <div className={`col-span-5 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4">Tracking Over Time (24h)</h3>
          {loading ? (
            <Skeleton className="h-[200px] w-full" />
          ) : timeChart.length === 0 ? (
            <div className={`h-[200px] flex items-center justify-center text-sm ${muted}`}>
              No tracking data yet
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={timeChart}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="time" stroke={axisColor} style={{ fontSize: '11px' }} />
                <YAxis stroke={axisColor} style={{ fontSize: '11px' }} />
                <Tooltip contentStyle={{
                  backgroundColor: isDark ? '#0F131D' : '#fff',
                  border: `1px solid ${primary}`, borderRadius: 8,
                }} />
                <Line type="monotone" dataKey="tracks" stroke={primary} strokeWidth={2}
                  dot={{ fill: primary, r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Trackers by Type Pie */}
        <div className={`col-span-3 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4">Trackers by Type</h3>
          {loading ? (
            <Skeleton className="h-[140px] w-full" />
          ) : typePie.length === 0 ? (
            <div className={`h-[140px] flex items-center justify-center text-sm ${muted}`}>
              No data yet
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={140}>
                <PieChart>
                  <Pie data={typePie} cx="50%" cy="50%"
                    innerRadius={45} outerRadius={65} paddingAngle={2} dataKey="value">
                    {typePie.map((entry: any, i: number) => (
                      <Cell key={`cell-${i}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(v: any) => [`${v}%`, '']}
                    contentStyle={{
                      backgroundColor: isDark ? '#0F131D' : '#fff',
                      border: `1px solid ${primary}`, borderRadius: 8, fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-3 space-y-2">
                {typePie.map((type: any) => (
                  <div key={type.name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded" style={{ backgroundColor: type.color }} />
                      <span className={`${muted} capitalize`}>{type.name}</span>
                    </div>
                    <span className={muted}>{type.value}%</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Active Tracks List */}
        <div className={`col-span-4 ${panel} border rounded-xl p-6`}>
          <h3 className="font-semibold mb-4">Active Tracks
            <span className={`ml-2 text-xs font-normal ${muted}`}>(last 10 min)</span>
          </h3>
          {loading ? (
            <div className="space-y-2">
              {[1,2,3,4].map(i => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : activeTracks.length === 0 ? (
            <div className={`py-10 text-center text-sm ${muted}`}>
              No active tracks in last 10 minutes
            </div>
          ) : (
            <div className={`space-y-2 divide-y ${divider}`}>
              {activeTracks.map((track: any) => (
                <div
                  key={track.id}
                  onClick={() => setSelected(track)}
                  className={`pt-2 first:pt-0 flex items-center justify-between cursor-pointer rounded-lg px-2 py-1.5 transition-colors ${
                    selected?.id === track.id
                      ? (isDark ? 'bg-cyan-500/10' : 'bg-amber-50')
                      : (isDark ? 'hover:bg-white/5' : 'hover:bg-gray-50')
                  }`}>
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
                    <div>
                      <p className={`text-xs font-mono ${isDark ? 'text-cyan-400' : 'text-amber-600'}`}>
                        TRK-{track.id}
                      </p>
                      <p className={`text-xs capitalize ${muted}`}>{track.type}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs">{fmtDuration(track.duration)}</p>
                    <p className={`text-xs ${track.confidence >= 70 ? 'text-green-400' : 'text-yellow-400'}`}>
                      {track.confidence}%
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row */}
      <div className="grid grid-cols-12 gap-6">

        {/* Trajectory Visualization (static grid — no coordinate data stored) */}
        <div className={`col-span-9 ${panel} border rounded-xl p-6`}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold">Trajectory Map</h3>
            <span className={`text-xs ${muted}`}>{activeTracks.length} active</span>
          </div>

          <div className={`relative rounded-lg border aspect-[16/9] overflow-hidden ${
            isDark ? 'bg-gradient-to-br from-gray-900 to-gray-800 border-white/10'
                   : 'bg-gradient-to-br from-gray-50 to-gray-100 border-gray-300'
          }`}>
            {/* Grid overlay */}
            <svg className={`absolute inset-0 w-full h-full ${isDark ? 'opacity-20' : 'opacity-10'}`}>
              <defs>
                <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke={primary} strokeWidth="0.5" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#grid)" />
            </svg>

            {/* Zone areas */}
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 600 400" preserveAspectRatio="none">
              <rect x="50" y="50" width="200" height="150" fill="none"
                stroke={isDark ? '#374151' : '#D1D5DB'} strokeWidth="1.5" rx="4"/>
              <rect x="270" y="50" width="280" height="150" fill="none"
                stroke={isDark ? '#374151' : '#D1D5DB'} strokeWidth="1.5" rx="4"/>
              <rect x="50" y="220" width="500" height="130" fill="none"
                stroke={isDark ? '#374151' : '#D1D5DB'} strokeWidth="1.5" rx="4"/>
              <text x="145" y="78" fill={isDark ? '#6B7280' : '#9CA3AF'} fontSize="12" fontWeight="600">Zone A</text>
              <text x="405" y="78" fill={isDark ? '#6B7280' : '#9CA3AF'} fontSize="12" fontWeight="600">Zone B</text>
              <text x="295" y="248" fill={isDark ? '#6B7280' : '#9CA3AF'} fontSize="12" fontWeight="600">Zone C</text>

              {/* Render one dot per active track, distributed across zones */}
              {activeTracks.map((track: any, i: number) => {
                const color = typeColor(track.type);
                // Spread dots across the map using index-based positioning
                const positions = [
                  [130, 130], [170, 110], [390, 130], [410, 110],
                  [200, 300], [300, 310], [400, 290], [150, 280],
                  [500, 120], [350, 170],
                ];
                const [cx, cy] = positions[i % positions.length];
                return (
                  <g key={track.id}>
                    <circle cx={cx} cy={cy} r="8" fill={color} opacity="0.3" />
                    <circle cx={cx} cy={cy} r="4" fill={color} />
                    <text x={cx + 8} y={cy + 4} fill={color} fontSize="9">
                      {track.type.substring(0, 3).toUpperCase()}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Legend */}
            {activeTracks.length > 0 && (
              <div className="absolute bottom-3 left-3 bg-black/60 backdrop-blur-sm rounded-lg p-2.5 space-y-1.5">
                {activeTracks.slice(0, 5).map((track: any) => (
                  <div key={track.id} className="flex items-center gap-2 text-xs text-white">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: typeColor(track.type) }} />
                    <span className="font-mono">TRK-{track.id}</span>
                    <span className={`${muted} capitalize`}>{track.type}</span>
                  </div>
                ))}
              </div>
            )}

            {activeTracks.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center">
                <p className={`text-sm ${muted}`}>No active tracks to display</p>
              </div>
            )}
          </div>
        </div>

        {/* Track Details Panel */}
        <div className="col-span-3 space-y-4">
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm">Track Details</h3>
            {!selected ? (
              <p className={`text-xs ${muted}`}>Click a track on the left to see details</p>
            ) : (
              <div className="space-y-3 text-xs">
                {[
                  ['Track ID',   `TRK-${selected.id}`],
                  ['Type',       selected.type],
                  ['Duration',   fmtDuration(selected.duration)],
                  ['Confidence', `${selected.confidence}%`],
                  ['Status',     'Active'],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between">
                    <span className={muted}>{label}</span>
                    <span className={
                      label === 'Confidence' ? (selected.confidence >= 70 ? 'text-green-400' : 'text-yellow-400')
                      : label === 'Track ID' ? (isDark ? 'font-mono text-cyan-400' : 'font-mono text-amber-600')
                      : label === 'Status' ? 'text-green-400'
                      : `capitalize`
                    }>{value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick stats */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm">Session Stats</h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className={muted}>Total unique tracks</span>
                <span>{(kpi.total_today ?? 0).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className={muted}>Currently active</span>
                <span className="text-green-400">{kpi.active_count ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className={muted}>Avg duration</span>
                <span>{kpi.avg_duration ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className={muted}>Avg confidence</span>
                <span>{kpi.track_accuracy ?? '—'}</span>
              </div>
            </div>
          </div>
        </div>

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
