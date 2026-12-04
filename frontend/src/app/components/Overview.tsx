import { useEffect, useState, useCallback } from 'react';
import { Activity, AlertTriangle, Camera, TrendingUp, Zap, RefreshCw } from 'lucide-react';
import {
  AreaChart, Area, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL } from '../../config/api';

const API = `${API_BASE_URL}/api`;
const REFRESH_MS = 5_000;

// ── CAVA-specific object colours ──────────────────────────────────────────────
const OBJECT_COLORS: Record<string, string> = {
  person:      '#06B6D4',
  laptop:      '#3B82F6',
  keyboard:    '#8B5CF6',
  monitor:     '#6366F1',
  mouse:       '#EC4899',
  bottle:      '#22C55E',
  cup:         '#14B8A6',
  chair:       '#F59E0B',
  'cell phone':'#F97316',
  book:        '#84CC16',
};
function objectColor(name: string, theme: string) {
  if (theme === 'light') return '#D97706';
  return OBJECT_COLORS[name.toLowerCase()] ?? '#6B7280';
}

// ── Fetch helpers ─────────────────────────────────────────────────────────────
async function fetchJSON(path: string) {
  const r = await fetch(`${API}${path}`);
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.json();
}

// ── Skeleton ──────────────────────────────────────────────────────────────────
function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-white/10 rounded ${className}`} />;
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function Overview() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const bg        = isDark ? 'bg-[#05050A]'       : 'bg-[#FFFBF5]';
  const panel     = isDark ? 'bg-[#0F131D] border-cyan-500/20' : 'bg-white border-amber-200';
  const muted     = isDark ? 'text-gray-400'      : 'text-gray-600';
  const gridColor = isDark ? '#1F2937'             : '#E5E7EB';
  const axisColor = isDark ? '#6B7280'             : '#9CA3AF';
  const primary   = isDark ? '#06B6D4'             : '#D97706';

  // Data state
  const [range,    setRange]    = useState<'24h'|'7d'|'30d'>('24h');
  const [summary,  setSummary]  = useState<any>(null);
  const [hourly,   setHourly]   = useState<any[]>([]);
  const [objects,  setObjects]  = useState<any[]>([]);
  const [alerts,   setAlerts]   = useState<any[]>([]);
  const [health,   setHealth]   = useState<any>(null);
  const [uptime,   setUptime]   = useState<any>(null);
  const [loading,  setLoading]  = useState(true);
  const [lastFetch,setLastFetch]= useState<Date | null>(null);

  const load = useCallback(async (r: '24h'|'7d'|'30d' = '24h') => {
    try {
      const [s, h, o, a, sys, up] = await Promise.all([
        fetchJSON('/detections/summary'),
        fetchJSON(`/analytics/hourly?range=${r}`),
        fetchJSON(`/analytics/objects?range=${r}`),
        fetchJSON('/alerts'),
        fetchJSON('/system/health'),
        fetchJSON('/system/uptime'),
      ]);
      setSummary(s);
      setHourly(h.map((row: any) => ({ time: row.hour ?? row.time, detections: row.interactions ?? row.count })));
      setObjects(o.map((row: any) => ({ ...row, color: objectColor(row.name, theme) })));
      setAlerts(a.slice(0, 5));
      setHealth(sys);
      setUptime(up);
      setLastFetch(new Date());
    } catch (e) {
      console.error('[Overview] fetch error', e);
    } finally {
      setLoading(false);
    }
  }, [theme]);

  useEffect(() => { load(range); }, [range, load]);

  // Silent periodic refresh respecting current range
  useEffect(() => {
    const id = setInterval(() => load(range), REFRESH_MS);
    return () => clearInterval(id);
  }, [range, load]);

  return (
    <div className={`p-8 space-y-6 ${bg}`}>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Overview</h1>
          <p className={`${muted} mt-1`}>Real-time system performance and monitoring</p>
        </div>
        <div className="flex items-center gap-3 text-sm text-gray-400">
          {lastFetch && (
            <span className={muted}>Updated {lastFetch.toLocaleTimeString()}</span>
          )}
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
          <button onClick={() => load(range)} title="Refresh now"
            className="p-1.5 rounded-lg hover:bg-white/10 transition-colors">
            <RefreshCw className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
            Live
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-5 gap-4">
        <KPICard
          icon={<Activity className="w-6 h-6" />}
          label="Detections Today"
          value={loading ? null : summary?.interactions_today?.toLocaleString() ?? '—'}
          change={summary ? 'today' : ''}
          positive
          color="primary"
        />
        <KPICard
          icon={<Camera className="w-6 h-6" />}
          label="Active Cameras"
          value="1"
          change="online"
          positive
          color="blue"
        />
        <KPICard
          icon={<AlertTriangle className="w-6 h-6" />}
          label="Active Alerts"
          value={loading ? null : String(summary?.alerts_today ?? '—')}
          change="today"
          positive={false}
          color="red"
        />
        <KPICard
          icon={<TrendingUp className="w-6 h-6" />}
          label="Avg Confidence"
          value={loading ? null : summary?.avg_confidence ? `${summary.avg_confidence}%` : '—'}
          change="detections"
          positive
          color="green"
        />
        <KPICard
          icon={<Zap className="w-6 h-6" />}
          label="System Uptime"
          value={loading ? null : uptime?.display ?? '—'}
          change="this session"
          positive
          color="purple"
        />
      </div>

      {/* Middle Row */}
      <div className="grid grid-cols-12 gap-6">

        {/* Detections Over Time */}
        <div className={`col-span-8 ${panel} border rounded-xl p-6`}>
          <h3 className="text-lg font-semibold mb-4">
            Detections Over Time
            <span className={`ml-2 text-sm font-normal ${muted}`}>
              {range === '24h' ? '(last 24 hours, hourly)' : range === '7d' ? '(last 7 days, daily)' : '(last 30 days, daily)'}
            </span>
          </h3>
          {loading ? (
            <Skeleton className="h-[280px] w-full" />
          ) : hourly.length === 0 ? (
            <div className={`h-[280px] flex items-center justify-center ${muted} text-sm`}>
              No detection data yet — start monitoring to populate this chart.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={hourly}>
                <defs>
                  <linearGradient id="colorDet" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor={primary} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={primary} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey="time" stroke={axisColor} tick={{ fontSize: 11 }} />
                <YAxis stroke={axisColor} tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? '#0F131D' : '#FFFFFF',
                    border: `1px solid ${primary}`,
                    borderRadius: '8px',
                    color: isDark ? '#FFFFFF' : '#1F2937',
                  }}
                />
                <Area type="monotone" dataKey="detections"
                  stroke={primary} strokeWidth={2} fill="url(#colorDet)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Object Categories */}
        <div className={`col-span-4 ${panel} border rounded-xl p-6`}>
          <h3 className="text-lg font-semibold mb-4">Object Categories</h3>
          {loading ? (
            <Skeleton className="h-[200px] w-full" />
          ) : objects.length === 0 ? (
            <div className={`h-[200px] flex items-center justify-center ${muted} text-sm text-center`}>
              No object data yet
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={objects} cx="50%" cy="50%"
                    innerRadius={55} outerRadius={85} paddingAngle={2} dataKey="value">
                    {objects.map((entry, i) => (
                      <Cell key={`cell-${i}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(v: any) => [`${v}%`, '']}
                    contentStyle={{
                      backgroundColor: isDark ? '#0F131D' : '#fff',
                      border: `1px solid ${primary}`,
                      borderRadius: 8,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-3 space-y-1.5">
                {objects.slice(0, 6).map((cat) => (
                  <div key={cat.name} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: cat.color }} />
                      <span className={muted}>{cat.name}</span>
                    </div>
                    <span className={muted}>{cat.value}%</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Row */}
      <div className="grid grid-cols-12 gap-6">

        {/* Recent Alerts */}
        <div className={`col-span-8 ${panel} border rounded-xl p-6`}>
          <h3 className="text-lg font-semibold mb-4">Recent Alerts</h3>
          {loading ? (
            <div className="space-y-3">
              {[1,2,3].map(i => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : alerts.length === 0 ? (
            <div className={`py-10 text-center ${muted} text-sm`}>
              No active alerts — system operating normally.
            </div>
          ) : (
            <div className="space-y-3">
              {alerts.map((alert) => (
                <div key={alert.id}
                  className={`flex items-start gap-4 p-3 rounded-lg border transition-all ${
                    isDark
                      ? 'bg-white/5 border-white/10 hover:border-cyan-500/30'
                      : 'bg-gray-50 border-gray-200 hover:border-amber-300'
                  }`}>
                  <div className={`p-2 rounded-lg ${getSeverityColor(alert.severity, theme)}`}>
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm truncate">{alert.message}</span>
                      <span className={`text-xs shrink-0 ${muted}`}>{alert.time}</span>
                    </div>
                    <span className={`text-xs ${getSeverityTextColor(alert.severity)}`}>
                      {alert.severity?.toUpperCase()} · {alert.type}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* System Health */}
        <div className={`col-span-4 ${panel} border rounded-xl p-6`}>
          <h3 className="text-lg font-semibold mb-4">System Health</h3>
          {loading || !health ? (
            <Skeleton className="h-full w-full min-h-[180px]" />
          ) : (
            <>
              <div className="flex items-center justify-center mb-6">
                <div className="relative w-32 h-32">
                  <svg className="w-full h-full transform -rotate-90">
                    <circle cx="64" cy="64" r="56"
                      stroke={isDark ? '#1F2937' : '#E5E7EB'}
                      strokeWidth="8" fill="none" />
                    <circle cx="64" cy="64" r="56"
                      stroke="url(#healthGradient)"
                      strokeWidth="8" fill="none"
                      strokeDasharray={`${2 * Math.PI * 56 * (health.score / 100)} ${2 * Math.PI * 56}`}
                      strokeLinecap="round" />
                    <defs>
                      <linearGradient id="healthGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%"   stopColor={isDark ? '#06B6D4' : '#D97706'} />
                        <stop offset="100%" stopColor={isDark ? '#3B82F6' : '#B45309'} />
                      </linearGradient>
                    </defs>
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-bold">{health.score}%</span>
                    <span className={`text-xs ${muted}`}>health</span>
                  </div>
                </div>
              </div>
              <div className="space-y-3">
                <HealthBar label="CPU Usage"  value={health.cpu}     />
                <HealthBar label="Memory"     value={health.memory}  />
                <HealthBar label="Storage"    value={health.storage} />
                <HealthBar label="Network"    value={health.network} />
              </div>
            </>
          )}
        </div>

      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function KPICard({ icon, label, value, change, positive, color }: any) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const colors: any = {
    dark: {
      primary: 'from-cyan-500/20 to-cyan-600/20 border-cyan-500/30 text-cyan-400',
      blue:    'from-blue-500/20 to-blue-600/20 border-blue-500/30 text-blue-400',
      red:     'from-red-500/20 to-red-600/20 border-red-500/30 text-red-400',
      green:   'from-green-500/20 to-green-600/20 border-green-500/30 text-green-400',
      purple:  'from-purple-500/20 to-purple-600/20 border-purple-500/30 text-purple-400',
    },
    light: {
      primary: 'from-amber-500/10 to-orange-500/10 border-amber-300 text-amber-700',
      blue:    'from-blue-500/10 to-blue-600/10 border-blue-300 text-blue-700',
      red:     'from-red-500/10 to-red-600/10 border-red-300 text-red-700',
      green:   'from-green-500/10 to-green-600/10 border-green-300 text-green-700',
      purple:  'from-purple-500/10 to-purple-600/10 border-purple-300 text-purple-700',
    },
  };

  const cls = (isDark ? colors.dark : colors.light)[color] ?? '';

  return (
    <div className={`bg-gradient-to-br ${cls} border rounded-xl p-4`}>
      <div className="flex items-start justify-between mb-3">
        <div className="p-2 rounded-lg bg-white/5">{icon}</div>
        <span className={`text-xs ${positive ? 'text-green-400' : 'text-red-400'}`}>{change}</span>
      </div>
      <div>
        {value === null ? (
          <div className="h-8 w-20 animate-pulse bg-white/10 rounded mb-1" />
        ) : (
          <p className="text-2xl font-bold mb-1">{value}</p>
        )}
        <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>{label}</p>
      </div>
    </div>
  );
}

function HealthBar({ label, value }: { label: string; value: number }) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const muted = isDark ? 'text-gray-400' : 'text-gray-600';
  const bg    = isDark ? 'bg-white/10'   : 'bg-gray-200';
  const from  = isDark ? 'from-cyan-500' : 'from-amber-500';
  const to    = isDark ? 'to-blue-500'   : 'to-orange-500';
  const barColor = value > 85 ? 'from-red-500 to-red-400' : `${from} ${to}`;

  return (
    <div>
      <div className="flex items-center justify-between text-sm mb-1">
        <span className={muted}>{label}</span>
        <span className={value > 85 ? 'text-red-400' : ''}>{value}%</span>
      </div>
      <div className={`h-2 ${bg} rounded-full overflow-hidden`}>
        <div
          className={`h-full bg-gradient-to-r ${barColor} rounded-full transition-all duration-500`}
          style={{ width: `${Math.min(value, 100)}%` }}
        />
      </div>
    </div>
  );
}

function getSeverityColor(severity: string, theme: string) {
  const colors: any = {
    high:   theme === 'dark' ? 'bg-red-500/20 text-red-400'    : 'bg-red-100 text-red-700',
    medium: theme === 'dark' ? 'bg-yellow-500/20 text-yellow-400' : 'bg-yellow-100 text-yellow-700',
    low:    theme === 'dark' ? 'bg-blue-500/20 text-blue-400'  : 'bg-blue-100 text-blue-700',
  };
  return colors[severity] ?? colors.low;
}

function getSeverityTextColor(severity: string) {
  return severity === 'high' ? 'text-red-400' : severity === 'medium' ? 'text-yellow-400' : 'text-blue-400';
}
