/**
 * Alerts.tsx — CAVA v1
 *
 * Fully wired to the backend:
 *   GET  /api/alerts?resolved=false     → active alerts
 *   GET  /api/alerts?resolved=true      → resolved alerts
 *   PATCH /api/alerts/{id}/resolve      → mark resolved
 *
 * KPI counts, severity pie chart and the alerts-over-time chart
 * are all derived from the live API data — no more hardcoded arrays.
 *
 * Auto-refreshes every 15 seconds. Incoming alerts pulse briefly.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  AlertTriangle, Bell, CheckCircle, XCircle, RefreshCw,
  Shield, Clock, Filter, ChevronDown, ChevronLeft, ChevronRight,
} from 'lucide-react';
import {
  PieChart, Pie, Cell, AreaChart, Area,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL } from '../../config/api';

// ── Types ─────────────────────────────────────────────────────────────────────

interface AlertRecord {
  id: number;
  severity: string;   // 'critical' | 'high' | 'medium' | 'low'
  type: string;       // alert title
  message: string;
  status: string;     // 'active' | 'resolved'
  time: string;       // pre-formatted "HH:MM"
}

// Map backend severity names → display names
const SEV_LABEL: Record<string, string> = {
  critical: 'Critical',
  high:     'High',
  medium:   'Warning',
  low:      'Info',
};
const SEV_SORT: Record<string, number> = {
  critical: 0, high: 1, medium: 2, low: 3,
};

// ── Severity + status styling helpers ─────────────────────────────────────────

function sevBadge(sev: string, isDark: boolean) {
  const s = sev.toLowerCase();
  if (s === 'critical') return isDark ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-red-100 text-red-700 border border-red-300';
  if (s === 'high')     return isDark ? 'bg-orange-500/20 text-orange-400 border border-orange-500/30' : 'bg-orange-100 text-orange-700 border border-orange-300';
  if (s === 'medium')   return isDark ? 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/30' : 'bg-yellow-100 text-yellow-700 border border-yellow-300';
  return isDark ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' : 'bg-blue-100 text-blue-700 border border-blue-300';
}

function sevIcon(sev: string) {
  const s = sev.toLowerCase();
  if (s === 'critical') return <XCircle    className="w-3.5 h-3.5 shrink-0 text-red-400" />;
  if (s === 'high')     return <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-orange-400" />;
  if (s === 'medium')   return <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-yellow-400" />;
  return                       <Bell        className="w-3.5 h-3.5 shrink-0 text-blue-400" />;
}

function statusBadge(status: string, isDark: boolean) {
  if (status === 'resolved')
    return isDark ? 'bg-green-500/20 text-green-400' : 'bg-green-100 text-green-700';
  return isDark ? 'bg-red-500/20 text-red-400' : 'bg-red-100 text-red-700';
}

const SEV_COLOR: Record<string, string> = {
  critical: '#EF4444',
  high:     '#F97316',
  medium:   '#F59E0B',
  low:      '#3B82F6',
};

const ITEMS_PER_PAGE = 10;

// ── Main component ────────────────────────────────────────────────────────────

export default function Alerts() {
  const { theme } = useTheme();
  const isDark      = theme === 'dark';
  const bg          = isDark ? 'bg-[#05050A]'                   : 'bg-[#FFFBF5]';
  const panel       = isDark ? 'bg-[#0F131D] border-cyan-500/20' : 'bg-white border-amber-200';
  const muted       = isDark ? 'text-gray-400'                  : 'text-gray-600';
  const divider     = isDark ? 'border-cyan-500/20'             : 'border-amber-200';
  const rowHover    = isDark ? 'hover:bg-white/5'               : 'hover:bg-gray-50';
  const gridColor   = isDark ? '#1F2937'                        : '#E5E7EB';
  const axisColor   = isDark ? '#6B7280'                        : '#9CA3AF';
  const accent      = isDark ? 'text-cyan-400'                  : 'text-amber-600';
  const accentBg    = isDark ? 'bg-cyan-600 hover:bg-cyan-700'  : 'bg-amber-600 hover:bg-amber-700';

  // ── State ──────────────────────────────────────────────────────────────────
  const [activeAlerts,   setActiveAlerts]   = useState<AlertRecord[]>([]);
  const [resolvedAlerts, setResolvedAlerts] = useState<AlertRecord[]>([]);
  const [tab,            setTab]            = useState<'active' | 'resolved'>('active');
  const [filterSev,      setFilterSev]      = useState<string>('all');
  const [page,           setPage]           = useState(1);
  const [resolving,      setResolving]      = useState<Set<number>>(new Set());
  const [loading,        setLoading]        = useState(true);
  const [lastRefresh,    setLastRefresh]    = useState<Date>(new Date());
  const [newIds,         setNewIds]         = useState<Set<number>>(new Set()); // pulse animation
  const prevActiveIds    = useRef<Set<number>>(new Set());

  // ── Fetch ──────────────────────────────────────────────────────────────────
  const fetchAlerts = useCallback(async () => {
    try {
      const [activeRes, resolvedRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/alerts?resolved=false`),
        fetch(`${API_BASE_URL}/api/alerts?resolved=true`),
      ]);
      const active: AlertRecord[]   = await activeRes.json();
      const resolved: AlertRecord[] = await resolvedRes.json();

      // Detect genuinely new alerts and pulse them
      const incomingIds = new Set(active.map(a => a.id));
      const fresh = [...incomingIds].filter(id => !prevActiveIds.current.has(id));
      if (fresh.length > 0) {
        setNewIds(new Set(fresh));
        setTimeout(() => setNewIds(new Set()), 2500);
      }
      prevActiveIds.current = incomingIds;

      // Sort newest-first by ID (auto-increment = chronological order)
      const sorted = [...active].sort((a, b) => b.id - a.id);
      setActiveAlerts(sorted);
      setResolvedAlerts([...resolved].sort((a, b) => b.id - a.id));
      setLastRefresh(new Date());
      setLoading(false);
    } catch {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 15_000);
    return () => clearInterval(interval);
  }, [fetchAlerts]);

  // ── Resolve action ─────────────────────────────────────────────────────────
  const resolveAlert = async (id: number) => {
    setResolving(prev => new Set(prev).add(id));
    try {
      await fetch(`${API_BASE_URL}/api/alerts/${id}/resolve`, { method: 'PATCH' });
      // Optimistic: move alert from active → resolved
      setActiveAlerts(prev => prev.filter(a => a.id !== id));
      setResolvedAlerts(prev => {
        const found = activeAlerts.find(a => a.id === id);
        return found ? [{ ...found, status: 'resolved' }, ...prev] : prev;
      });
    } catch {
      /* silently revert - next poll will correct state */
    } finally {
      setResolving(prev => { const s = new Set(prev); s.delete(id); return s; });
    }
  };

  // ── Derived stats for KPIs and charts ─────────────────────────────────────
  const all = [...activeAlerts, ...resolvedAlerts];

  const kpi = {
    total:    all.length,
    critical: all.filter(a => a.severity === 'critical').length,
    high:     all.filter(a => a.severity === 'high').length,
    medium:   all.filter(a => a.severity === 'medium').length,
    resolved: resolvedAlerts.length,
  };

  const sevPieData = ['critical', 'high', 'medium', 'low']
    .map(s => ({
      name:  SEV_LABEL[s] ?? s,
      value: all.filter(a => a.severity === s).length,
      color: SEV_COLOR[s],
    }))
    .filter(d => d.value > 0);

  // Build a simple hourly-bucket chart from the alert timestamps (HH:MM format)
  // Group into rough 4-hour buckets since we only have HH:MM from the API
  // Build a 24-bucket hourly chart (00:00 → 23:00).
  // Each alert's "time" field is already "HH:MM" from the backend so we can
  // extract the hour directly and place it in the correct bucket.
  const timeChart = (() => {
    // Initialise all 24 hours to zero so every hour always appears on the axis.
    const buckets = Array.from({ length: 24 }, (_, h) => ({
      time:     `${String(h).padStart(2, '0')}:00`,
      critical: 0,
      warning:  0,
      info:     0,
    }));

    all.forEach(a => {
      const hour = parseInt(a.time?.split(':')[0] ?? '0', 10);
      if (hour < 0 || hour > 23) return;
      const sev = a.severity.toLowerCase();
      if (sev === 'critical')                      buckets[hour].critical++;
      else if (sev === 'high' || sev === 'medium') buckets[hour].warning++;
      else                                         buckets[hour].info++;
    });

    return buckets;
  })();

  // Filtered list → paginated slice for the table
  const filtered = (tab === 'active' ? activeAlerts : resolvedAlerts)
    .filter(a => filterSev === 'all' || a.severity === filterSev);
  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage   = Math.min(page, totalPages);
  const displayed  = filtered.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className={`p-8 space-y-6 ${bg}`}>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Alerts</h1>
          <p className={`${muted} mt-1`}>
            AI-generated alerts from the monitoring pipeline
            {!loading && (
              <span className={`ml-3 text-xs ${muted}`}>
                Last updated {lastRefresh.toLocaleTimeString()}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={fetchAlerts}
            className={`px-4 py-2 rounded-lg text-sm transition-all flex items-center gap-2 ${
              isDark ? 'bg-white/10 hover:bg-white/20' : 'bg-gray-100 hover:bg-gray-200'
            }`}
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
          <button className={`px-5 py-2 rounded-lg font-medium text-sm transition-all flex items-center gap-2 text-white ${accentBg}`}>
            <Bell className="w-4 h-4" /> Configure Rules
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-5 gap-4">
        <KPICard icon={<Shield       className="w-5 h-5" />} label="Total Alerts"    value={loading ? '—' : String(kpi.total)}    color="primary" isDark={isDark} />
        <KPICard icon={<XCircle      className="w-5 h-5" />} label="Critical"        value={loading ? '—' : String(kpi.critical)} color="red"     isDark={isDark} />
        <KPICard icon={<AlertTriangle className="w-5 h-5" />} label="High / Warning" value={loading ? '—' : String(kpi.high + kpi.medium)} color="yellow" isDark={isDark} />
        <KPICard icon={<Bell         className="w-5 h-5" />} label="Active Now"      value={loading ? '—' : String(activeAlerts.length)}   color="blue"    isDark={isDark} />
        <KPICard icon={<CheckCircle  className="w-5 h-5" />} label="Resolved"        value={loading ? '—' : String(kpi.resolved)} color="green"   isDark={isDark} />
      </div>

      {/* Main grid */}
      <div className="grid grid-cols-12 gap-6">

        {/* Alert feed — 9 cols */}
        <div className={`col-span-9 ${panel} border rounded-xl overflow-hidden`}>

          {/* Feed header: tabs + filter */}
          <div className={`px-4 py-3 border-b ${divider} flex items-center justify-between gap-3`}>
            <div className="flex items-center gap-1">
              <TabBtn
                active={tab === 'active'}
                label={`Active${activeAlerts.length > 0 ? ` (${activeAlerts.length})` : ''}`}
                onClick={() => { setTab('active'); setPage(1); }}
                isDark={isDark}
                pulse={activeAlerts.length > 0}
              />
              <TabBtn
                active={tab === 'resolved'}
                label={`Resolved (${resolvedAlerts.length})`}
                onClick={() => { setTab('resolved'); setPage(1); }}
                isDark={isDark}
              />
            </div>

            {/* Severity filter */}
            <div className="flex items-center gap-1.5">
              <Filter className={`w-3.5 h-3.5 ${muted}`} />
              <div className="relative">
                <select
                  value={filterSev}
                  onChange={e => { setFilterSev(e.target.value); setPage(1); }}
                  className={`appearance-none text-xs px-3 py-1.5 pr-7 rounded-lg border cursor-pointer ${
                    isDark
                      ? 'bg-white/5 border-white/10 text-gray-300'
                      : 'bg-gray-50 border-gray-200 text-gray-700'
                  }`}
                >
                  <option value="all">All severities</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Warning</option>
                  <option value="low">Info</option>
                </select>
                <ChevronDown className={`w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none ${muted}`} />
              </div>
            </div>
          </div>

          {/* Table */}
          {loading ? (
            <div className={`p-12 text-center text-sm ${muted} animate-pulse`}>
              Loading alerts…
            </div>
          ) : displayed.length === 0 ? (
            <EmptyState tab={tab} filterSev={filterSev} isDark={isDark} muted={muted} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className={`${isDark ? 'bg-white/5' : 'bg-gray-50'} border-b ${divider}`}>
                  <tr className={`text-left text-xs ${muted}`}>
                    <th className="px-4 py-3 font-medium">ID</th>
                    <th className="px-4 py-3 font-medium">Severity</th>
                    <th className="px-4 py-3 font-medium">Alert</th>
                    <th className="px-4 py-3 font-medium">Message</th>
                    <th className="px-4 py-3 font-medium">Time</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    {tab === 'active' && <th className="px-4 py-3 font-medium">Action</th>}
                  </tr>
                </thead>
                <tbody className={isDark ? 'divide-y divide-white/5' : 'divide-y divide-gray-100'}>
                  {displayed.map(alert => (
                    <tr
                      key={alert.id}
                      className={`transition-all ${rowHover} ${
                        newIds.has(alert.id)
                          ? isDark
                            ? 'bg-cyan-500/10 animate-pulse'
                            : 'bg-amber-50 animate-pulse'
                          : ''
                      }`}
                    >
                      {/* ID */}
                      <td className={`px-4 py-3 text-xs font-mono ${accent}`}>
                        ALT-{String(alert.id).padStart(4, '0')}
                      </td>

                      {/* Severity badge */}
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${sevBadge(alert.severity, isDark)}`}>
                          {sevIcon(alert.severity)}
                          {SEV_LABEL[alert.severity] ?? alert.severity}
                        </span>
                      </td>

                      {/* Title */}
                      <td className="px-4 py-3 text-xs font-medium max-w-[160px] truncate">
                        {alert.type}
                      </td>

                      {/* Message */}
                      <td className={`px-4 py-3 text-xs ${muted} max-w-[280px]`}>
                        <p className="truncate" title={alert.message}>{alert.message}</p>
                      </td>

                      {/* Time */}
                      <td className={`px-4 py-3 text-xs ${muted} whitespace-nowrap`}>
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {alert.time}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${statusBadge(alert.status, isDark)}`}>
                          {alert.status === 'resolved' ? '✓ Resolved' : '● Active'}
                        </span>
                      </td>

                      {/* Resolve button */}
                      {tab === 'active' && (
                        <td className="px-4 py-3">
                          <button
                            onClick={() => resolveAlert(alert.id)}
                            disabled={resolving.has(alert.id)}
                            className={`px-2.5 py-1 rounded text-xs font-medium transition-all disabled:opacity-40 flex items-center gap-1 ${
                              isDark
                                ? 'bg-green-500/20 text-green-400 hover:bg-green-500/30'
                                : 'bg-green-100 text-green-700 hover:bg-green-200'
                            }`}
                          >
                            {resolving.has(alert.id) ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <CheckCircle className="w-3 h-3" />
                            )}
                            Resolve
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* ── Pagination bar ── */}
          {!loading && filtered.length > ITEMS_PER_PAGE && (
            <div className={`flex items-center justify-between px-4 py-3 border-t ${divider}`}>
              {/* Left: count info */}
              <p className={`text-xs ${muted}`}>
                Showing{' '}
                <span className="font-medium">
                  {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, filtered.length)}
                </span>
                {' '}of{' '}
                <span className="font-medium">{filtered.length}</span>
                {' '}alerts
              </p>

              {/* Right: prev / page indicator / next */}
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={safePage === 1}
                  className={`p-1.5 rounded-lg transition-all disabled:opacity-30 ${
                    isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {/* Page number pills */}
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter(p => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                  .reduce<(number | '...')[]>((acc, p, idx, arr) => {
                    if (idx > 0 && p - (arr[idx - 1] as number) > 1) acc.push('...');
                    acc.push(p);
                    return acc;
                  }, [])
                  .map((item, idx) =>
                    item === '...' ? (
                      <span key={`ellipsis-${idx}`} className={`px-1 text-xs ${muted}`}>…</span>
                    ) : (
                      <button
                        key={item}
                        onClick={() => setPage(item as number)}
                        className={`min-w-[28px] h-7 px-2 rounded-lg text-xs font-medium transition-all ${
                          safePage === item
                            ? isDark
                              ? 'bg-cyan-500/30 text-cyan-300 border border-cyan-500/40'
                              : 'bg-amber-100 text-amber-700 border border-amber-300'
                            : isDark
                              ? 'hover:bg-white/10 text-gray-400'
                              : 'hover:bg-gray-100 text-gray-600'
                        }`}
                      >
                        {item}
                      </button>
                    )
                  )
                }

                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={safePage === totalPages}
                  className={`p-1.5 rounded-lg transition-all disabled:opacity-30 ${
                    isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100'
                  }`}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sidebar — 3 cols */}
        <div className="col-span-3 space-y-4">

          {/* Severity distribution */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
              <Shield className={`w-4 h-4 ${accent}`} />
              Alerts by Severity
            </h3>
            {sevPieData.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={140}>
                  <PieChart>
                    <Pie
                      data={sevPieData}
                      cx="50%" cy="50%"
                      innerRadius={38} outerRadius={58}
                      paddingAngle={2}
                      dataKey="value"
                    >
                      {sevPieData.map((entry, i) => (
                        <Cell key={i} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: isDark ? '#0F131D' : '#fff',
                        border: 'none', fontSize: 11,
                      }}
                      formatter={(v: any, name: any) => [`${v} alerts`, name]}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="mt-2 space-y-2">
                  {sevPieData.map(item => (
                    <div key={item.name} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                        <span className={muted}>{item.name}</span>
                      </div>
                      <span className="font-medium">
                        {item.value}
                        <span className={`ml-1 ${muted}`}>
                          ({all.length ? Math.round((item.value / all.length) * 100) : 0}%)
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className={`text-xs text-center py-6 ${muted}`}>No alerts yet</p>
            )}
          </div>

          {/* Alerts over time */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
              <Clock className={`w-4 h-4 ${accent}`} />
              Alerts Over Time
            </h3>
             <ResponsiveContainer width="100%" height={150}>
              <AreaChart data={timeChart}>
                <defs>
                  <linearGradient id="critGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#EF4444" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#EF4444" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="warnGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#F97316" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#F97316" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="infoGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#3B82F6" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  dataKey="time"
                  stroke={axisColor}
                  style={{ fontSize: '10px' }}
                  ticks={['00:00','02:00','04:00','06:00','08:00','10:00','12:00','14:00','16:00','18:00','20:00','22:00']}
                />
                <YAxis stroke={axisColor} style={{ fontSize: '10px' }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    background: isDark ? '#0F131D' : '#fff',
                    border: 'none', fontSize: 11,
                  }}
                />
                <Area type="monotone" dataKey="critical" stackId="1"
                  stroke="#EF4444" fill="url(#critGrad)" />
                <Area type="monotone" dataKey="warning"  stackId="1"
                  stroke="#F97316" fill="url(#warnGrad)" />
                <Area type="monotone" dataKey="info"     stackId="1"
                  stroke="#3B82F6" fill="url(#infoGrad)" />
              </AreaChart>
            </ResponsiveContainer>

            <div className="flex items-center gap-3 mt-2 justify-center">
              {[
                { label: 'Critical', color: '#EF4444' },
                { label: 'Warning',  color: '#F97316' },
                { label: 'Info',     color: '#3B82F6' },
              ].map(({ label, color }) => (
                <div key={label} className="flex items-center gap-1 text-[10px]">
                  <div className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                  <span className={muted}>{label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Quick stats */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm">Alert Engine Rules</h3>
            <div className="space-y-2 text-xs">
              {[
                { label: 'Camera Feed Lost',          desc: '5 min with zero detections',          sev: 'critical', color: 'text-red-400'    },
                { label: 'Unusual Inactivity',        desc: '30 min with no user activity',        sev: 'high',     color: 'text-orange-400' },
                { label: 'Extended Screen Time',      desc: '3+ hours cumulative laptop use',      sev: 'high',     color: 'text-orange-400' },
                { label: 'Low Detection Confidence',  desc: 'Avg confidence <35% for 3+ min',      sev: 'high',     color: 'text-orange-400' },
                { label: 'High Phone Usage',          desc: '>40% of session time on phone',        sev: 'medium',   color: 'text-yellow-400' },
                { label: 'Device Left Unattended',    desc: 'Laptop visible, no person for 5 min', sev: 'medium',   color: 'text-yellow-400' },
                { label: 'Session Started',           desc: 'First person detected in session',    sev: 'low',      color: 'text-blue-400'   },
              ].map(({ label, desc, sev, color }) => (
                <div key={label} className={`p-2.5 rounded-lg ${isDark ? 'bg-white/5' : 'bg-gray-50'}`}>
                  <div className="flex items-center justify-between mb-0.5">
                    <span className={`font-medium ${color}`}>{label}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium capitalize ${
                      sev === 'critical' ? (isDark ? 'bg-red-500/20 text-red-400'     : 'bg-red-100 text-red-700')
                    : sev === 'high'     ? (isDark ? 'bg-orange-500/20 text-orange-400': 'bg-orange-100 text-orange-700')
                    : sev === 'medium'   ? (isDark ? 'bg-yellow-500/20 text-yellow-400': 'bg-yellow-100 text-yellow-700')
                    :                     (isDark ? 'bg-blue-500/20 text-blue-400'    : 'bg-blue-100 text-blue-700')
                    }`}>{sev}</span>
                  </div>
                  <div className={muted}>{desc}</div>
                </div>
              ))}
              <p className={`text-[10px] pt-1 ${muted}`}>
                All rules have a 10-minute cooldown between repeat fires.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function TabBtn({
  active, label, onClick, isDark, pulse = false,
}: {
  active: boolean; label: string; onClick: () => void;
  isDark: boolean; pulse?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
        active
          ? isDark
            ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
            : 'bg-amber-100 text-amber-700 border border-amber-300'
          : isDark
            ? 'text-gray-400 hover:bg-white/10'
            : 'text-gray-600 hover:bg-gray-100'
      }`}
    >
      {pulse && <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />}
      {label}
    </button>
  );
}

function EmptyState({
  tab, filterSev, isDark, muted,
}: {
  tab: string; filterSev: string; isDark: boolean; muted: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-3">
      <div className={`w-14 h-14 rounded-full flex items-center justify-center ${isDark ? 'bg-white/5' : 'bg-gray-100'}`}>
        {tab === 'active'
          ? <CheckCircle className="w-7 h-7 text-green-400" />
          : <Bell        className="w-7 h-7 opacity-30" />}
      </div>
      <p className="font-medium">
        {tab === 'active' ? 'No active alerts' : 'No resolved alerts'}
      </p>
      <p className={`text-xs text-center max-w-[200px] ${muted}`}>
        {tab === 'active'
          ? filterSev !== 'all'
            ? 'No active alerts match the selected severity filter.'
            : 'The alert engine is running. Alerts appear here when thresholds are crossed.'
          : 'Resolved alerts will appear here after you mark active alerts as resolved.'}
      </p>
    </div>
  );
}

function KPICard({ icon, label, value, color, isDark }: {
  icon: React.ReactNode; label: string; value: string;
  color: string; isDark: boolean;
}) {
  const dark: Record<string, string> = {
    primary: 'from-cyan-500/20 to-cyan-600/20 border-cyan-500/30 text-cyan-400',
    red:     'from-red-500/20 to-red-600/20 border-red-500/30 text-red-400',
    yellow:  'from-yellow-500/20 to-yellow-600/20 border-yellow-500/30 text-yellow-400',
    blue:    'from-blue-500/20 to-blue-600/20 border-blue-500/30 text-blue-400',
    green:   'from-green-500/20 to-green-600/20 border-green-500/30 text-green-400',
  };
  const light: Record<string, string> = {
    primary: 'from-amber-50 to-orange-50 border-amber-200 text-amber-700',
    red:     'from-red-50 to-red-100 border-red-200 text-red-700',
    yellow:  'from-yellow-50 to-yellow-100 border-yellow-200 text-yellow-700',
    blue:    'from-blue-50 to-blue-100 border-blue-200 text-blue-700',
    green:   'from-green-50 to-green-100 border-green-200 text-green-700',
  };
  const cls = (isDark ? dark : light)[color] ?? '';
  const muted = isDark ? 'text-gray-400' : 'text-gray-600';

  return (
    <div className={`bg-gradient-to-br ${cls} border rounded-xl p-4`}>
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-3 ${isDark ? 'bg-white/10' : 'bg-white/60'} ${cls.split(' ').find(c => c.startsWith('text-')) ?? ''}`}>
        {icon}
      </div>
      <p className="text-2xl font-bold mb-0.5">{value}</p>
      <p className={`text-xs ${muted}`}>{label}</p>
    </div>
  );
}
