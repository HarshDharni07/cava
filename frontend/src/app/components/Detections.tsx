import { useEffect, useState, useCallback } from 'react';
import { Activity, CheckCircle, Clock, Filter, TrendingUp, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL } from '../../config/api';

const API = `${API_BASE_URL}/api`;

// CAVA-specific label colours (same palette as Overview)
const LABEL_COLORS: Record<string, { bg: string; text: string }> = {
  person:       { bg: 'bg-cyan-500/20',   text: 'text-cyan-400'   },
  laptop:       { bg: 'bg-blue-500/20',   text: 'text-blue-400'   },
  keyboard:     { bg: 'bg-purple-500/20', text: 'text-purple-400' },
  monitor:      { bg: 'bg-indigo-500/20', text: 'text-indigo-400' },
  mouse:        { bg: 'bg-pink-500/20',   text: 'text-pink-400'   },
  bottle:       { bg: 'bg-green-500/20',  text: 'text-green-400'  },
  cup:          { bg: 'bg-teal-500/20',   text: 'text-teal-400'   },
  chair:        { bg: 'bg-yellow-500/20', text: 'text-yellow-400' },
  'cell phone': { bg: 'bg-orange-500/20', text: 'text-orange-400' },
  book:         { bg: 'bg-lime-500/20',   text: 'text-lime-400'   },
};
const LIGHT_LABEL = { bg: 'bg-amber-100', text: 'text-amber-700' };

function labelColor(label: string, isDark: boolean) {
  if (!isDark) return LIGHT_LABEL;
  return LABEL_COLORS[label?.toLowerCase()] ?? { bg: 'bg-gray-500/20', text: 'text-gray-400' };
}

const PIE_COLORS: Record<string, string> = {
  person: '#06B6D4', laptop: '#3B82F6', keyboard: '#8B5CF6', monitor: '#6366F1',
  mouse: '#EC4899', bottle: '#22C55E', cup: '#14B8A6', chair: '#F59E0B',
  'cell phone': '#F97316', book: '#84CC16', misc: '#6B7280',
};

// ── Relative time helper ──────────────────────────────────────────────────────
function relativeTime(iso: string | null): string {
  if (!iso) return '—';
  const diffMs = Date.now() - new Date(iso).getTime();
  const secs = Math.floor(diffMs / 1000);
  if (secs < 5)  return 'just now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

// ── Skeleton ──────────────────────────────────────────────────────────────────
function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-white/10 rounded ${className}`} />;
}

// ── CAVA object types for filter dropdown ──────────────────────────────────────
const CAVA_TYPES = ['All Types', 'person', 'laptop', 'keyboard', 'monitor',
  'mouse', 'bottle', 'cup', 'chair', 'cell phone', 'book'];

const PER_PAGE = 20;

// ── Main ──────────────────────────────────────────────────────────────────────
export default function Detections() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const bg    = isDark ? 'bg-[#05050A]' : 'bg-[#FFFBF5]';
  const panel = isDark ? 'bg-[#0F131D] border-cyan-500/20' : 'bg-white border-amber-200';
  const muted = isDark ? 'text-gray-400' : 'text-gray-600';
  const divider = isDark ? 'border-cyan-500/20' : 'border-amber-200';
  const rowHover = isDark ? 'hover:bg-white/5' : 'hover:bg-gray-50';
  const divideRow = isDark ? 'divide-y divide-white/5' : 'divide-y divide-gray-100';
  const primary = isDark ? 'text-cyan-400' : 'text-amber-600';

  // Filters
  const [filterType, setFilterType] = useState('All Types');
  const [filterDate, setFilterDate] = useState('');
  const [page, setPage]             = useState(1);

  // Data
  const [summary,    setSummary]    = useState<any>(null);
  const [rows,       setRows]       = useState<any[]>([]);
  const [total,      setTotal]      = useState(0);
  const [objects,    setObjects]    = useState<any[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [tableLoad,  setTableLoad]  = useState(false);
  const [lastFetch,  setLastFetch]  = useState<Date | null>(null);

  // ── Fetch summary + objects (refreshed every 5s) ────────────────────────────
  const loadMeta = useCallback(async () => {
    try {
      const [s, o] = await Promise.all([
        fetch(`${API}/detections/summary`).then(r => r.json()),
        fetch(`${API}/analytics/objects`).then(r => r.json()),
      ]);
      setSummary(s);
      setObjects(o.map((x: any) => ({
        ...x,
        color: PIE_COLORS[x.name?.toLowerCase()] ?? '#6B7280',
      })));
      setLastFetch(new Date());
    } catch (e) {
      console.error('[Detections] meta fetch error', e);
    }
  }, []);

  // ── Fetch detection table rows ─────────────────────────────────────────────
  const loadTable = useCallback(async (pg = page, showLoader = false) => {
    if (showLoader) setTableLoad(true);
    try {
      const params = new URLSearchParams({
        page:     String(pg),
        per_page: String(PER_PAGE),
        ...(filterType !== 'All Types' && { scene: filterType }),
        ...(filterDate && { date: filterDate }),
      });
      const data = await fetch(`${API}/detections?${params}`).then(r => r.json());
      setRows(data.items ?? []);
      setTotal(data.total ?? 0);
    } catch (e) {
      console.error('[Detections] table fetch error', e);
    } finally {
      setTableLoad(false);
      setLoading(false);
    }
  }, [page, filterType, filterDate]);

  // Initial load + periodic silent refresh
  useEffect(() => {
    // First load: show skeleton
    loadMeta();
    loadTable(page, true);

    // Background refresh: silent (no skeleton)
    const id = setInterval(() => {
      loadMeta();
      loadTable(page, false);
    }, 5000);
    return () => clearInterval(id);
  }, [loadMeta, loadTable, page]);

  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));

  const applyFilters = () => { setPage(1); loadTable(1, true); };

  // Auto-apply when filter type changes
  useEffect(() => {
    setPage(1);
    loadTable(1, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterType]);

  return (
    <div className={`p-8 space-y-6 ${bg}`}>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Detections</h1>
          <p className={`${muted} mt-1`}>Real-time detection log and object analysis</p>
        </div>
        <div className="flex items-center gap-3 text-sm text-gray-400">
          {lastFetch && <span className={muted}>Updated {lastFetch.toLocaleTimeString()}</span>}
          <button onClick={() => { loadMeta(); loadTable(page); }}
            className="p-1.5 rounded-lg hover:bg-white/10 transition-colors" title="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-4 gap-4">
        <KPICard icon={<Activity className="w-5 h-5" />}
          label="Total Detections (All Time)"
          value={loading ? null : (summary?.total_all_time ?? 0).toLocaleString()} />
        <KPICard icon={<CheckCircle className="w-5 h-5" />}
          label="Today's Detections"
          value={loading ? null : (summary?.interactions_today ?? 0).toLocaleString()} />
        <KPICard icon={<TrendingUp className="w-5 h-5" />}
          label="Avg Confidence"
          value={loading ? null : summary?.avg_confidence ? `${summary.avg_confidence}%` : '—'} />
        <KPICard icon={<Clock className="w-5 h-5" />}
          label="Last Detection"
          value={loading ? null : relativeTime(summary?.last_detection ?? null)} />
      </div>

      {/* Main content */}
      <div className="grid grid-cols-12 gap-6">

        {/* Detection Log Table */}
        <div className={`col-span-9 ${panel} border rounded-xl overflow-hidden`}>
          <div className={`p-4 border-b ${divider} flex items-center justify-between`}>
            <h3 className="font-semibold">Detection Log</h3>
            <span className={`text-xs ${muted}`}>{total.toLocaleString()} total entries</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className={`${isDark ? 'bg-white/5' : 'bg-gray-50'} border-b ${divider}`}>
                <tr className={`text-left text-xs ${muted}`}>
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Object</th>
                  <th className="px-4 py-3 font-medium">Confidence</th>
                  <th className="px-4 py-3 font-medium">Interaction</th>
                  <th className="px-4 py-3 font-medium">Scene</th>
                  <th className="px-4 py-3 font-medium">Time</th>
                </tr>
              </thead>
              <tbody className={divideRow}>
                {tableLoad ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={6} className="px-4 py-3">
                        <Skeleton className="h-5 w-full" />
                      </td>
                    </tr>
                  ))
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`px-4 py-12 text-center text-sm ${muted}`}>
                      No detections found. Start the monitoring pipeline to generate data.
                    </td>
                  </tr>
                ) : rows.map((det) => {
                  const lc = labelColor(det.label, isDark);
                  const conf = typeof det.confidence === 'number' ? det.confidence : 0;
                  const confColor = conf >= 70 ? 'text-green-400' : conf >= 50 ? 'text-yellow-400' : 'text-red-400';
                  return (
                    <tr key={det.id} className={`${rowHover} transition-colors`}>
                      <td className={`px-4 py-3 text-xs font-mono ${primary}`}>{det.id}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${lc.bg} ${lc.text}`}>
                          {det.label ?? 'unknown'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className={`flex-1 max-w-[80px] h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-gray-200'}`}>
                            <div
                              className={`h-full rounded-full ${isDark ? 'bg-gradient-to-r from-cyan-500 to-green-500' : 'bg-gradient-to-r from-amber-500 to-green-500'}`}
                              style={{ width: `${Math.min(conf, 100)}%` }}
                            />
                          </div>
                          <span className={`text-xs ${confColor}`}>{conf}%</span>
                        </div>
                      </td>
                      <td className={`px-4 py-3 text-xs ${muted}`}>
                        {det.interaction ?? <span className="opacity-40">—</span>}
                      </td>
                      <td className={`px-4 py-3 text-xs ${muted}`}>
                        {det.scene ?? <span className="opacity-40">—</span>}
                      </td>
                      <td className={`px-4 py-3 text-xs ${muted}`}>{det.time}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className={`flex items-center justify-between px-4 py-3 border-t ${divider}`}>
            <span className={`text-xs ${muted}`}>
              Page {page} of {totalPages} · {total.toLocaleString()} rows
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className={`p-1.5 rounded transition-colors disabled:opacity-30 ${isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100'}`}>
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                className={`p-1.5 rounded transition-colors disabled:opacity-30 ${isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100'}`}>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="col-span-3 space-y-4">

          {/* Filters */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
              <Filter className="w-4 h-4" /> Filters
            </h3>
            <div className="space-y-3">
              <div>
              <label className={`text-xs ${muted} mb-1.5 block`}>Object Type</label>
              <CustomSelect
                value={filterType}
                onChange={setFilterType}
                options={CAVA_TYPES}
                isDark={isDark}
              />
              </div>
              <div>
                <label className={`text-xs ${muted} mb-1.5 block`}>Date</label>
                <input
                  type="date"
                  value={filterDate}
                  onChange={e => setFilterDate(e.target.value)}
                  className={`w-full px-3 py-2 border rounded-lg text-sm outline-none ${
                    isDark ? 'bg-white/5 border-white/10 focus:border-cyan-500/50' : 'bg-white border-gray-300 focus:border-amber-500'
                  }`}
                />
              </div>
              <div className="flex gap-2">
                <button onClick={applyFilters}
                  className={`flex-1 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                    isDark ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-400' : 'bg-amber-100 hover:bg-amber-200 text-amber-700'
                  }`}>
                  Apply
                </button>
                <button onClick={() => { setFilterType('All Types'); setFilterDate(''); setPage(1); }}
                  className={`px-3 py-2 rounded-lg text-sm transition-all ${
                    isDark ? 'bg-white/5 hover:bg-white/10 text-gray-400' : 'bg-gray-100 hover:bg-gray-200 text-gray-500'
                  }`}>
                  Clear
                </button>
              </div>
            </div>
          </div>

          {/* Object Distribution */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm">Object Distribution</h3>
            {objects.length === 0 ? (
              <div className={`py-8 text-center text-xs ${muted}`}>No data yet</div>
            ) : (
              <>
                <ResponsiveContainer width="100%" height={140}>
                  <PieChart>
                    <Pie data={objects} cx="50%" cy="50%"
                      innerRadius={40} outerRadius={60} paddingAngle={2} dataKey="value">
                      {objects.map((entry, i) => (
                        <Cell key={`cell-${i}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: any, _: any, props: any) => {
                        const item = props?.payload;
                        if (item?.name === 'misc') {
                          return [`${v}% (${item.count} detections — bottle, bowl, cup & other misc)`, ''];
                        }
                        return [`${v}% (${item?.count ?? ''})`, ''];
                      }}
                      contentStyle={{
                        backgroundColor: isDark ? '#0F131D' : '#fff',
                        border: `1px solid ${isDark ? '#06B6D4' : '#D97706'}`,
                        borderRadius: 8, fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="mt-3 space-y-2">
                  {objects.slice(0, 8).map((item) => (
                    <div key={item.name} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded" style={{ backgroundColor: item.color }} />
                        <span className={`${muted} capitalize`}>
                          {item.name === 'misc' ? 'Misc (other)' : item.name}
                        </span>
                      </div>
                      <span className={muted}>{item.value}%</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── CustomSelect — replaces native <select> so options are always visible ──────
function CustomSelect({
  value, onChange, options, isDark,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  isDark: boolean;
}) {
  const [open, setOpen] = useState(false);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const el = document.getElementById('cava-obj-select');
      if (el && !el.contains(e.target as Node)) setOpen(false);
    };
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const border  = isDark ? 'border-white/10' : 'border-gray-300';
  const bg      = isDark ? 'bg-[#0F131D]'    : 'bg-white';
  const hoverBg = isDark ? 'hover:bg-cyan-500/15' : 'hover:bg-amber-50';
  const selBg   = isDark ? 'bg-cyan-500/20 text-cyan-400' : 'bg-amber-100 text-amber-700';
  const textCol = isDark ? 'text-gray-200'   : 'text-gray-800';
  const chevron = isDark ? 'text-gray-400'   : 'text-gray-500';

  return (
    <div id="cava-obj-select" className="relative" style={{ zIndex: 50 }}>
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center justify-between px-3 py-2 border ${border} ${bg} rounded-lg text-sm capitalize ${textCol} outline-none transition-colors ${open ? (isDark ? 'border-cyan-500/50' : 'border-amber-400') : ''}`}
      >
        <span>{value}</span>
        <svg className={`w-4 h-4 ${chevron} transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Dropdown list */}
      {open && (
        <ul className={`absolute left-0 right-0 mt-1 ${bg} border ${border} rounded-lg shadow-xl overflow-hidden max-h-60 overflow-y-auto`}
          style={{ zIndex: 9999 }}>
          {options.map(opt => (
            <li key={opt}>
              <button
                type="button"
                onClick={() => { onChange(opt); setOpen(false); }}
                className={`w-full text-left px-3 py-2 text-sm capitalize transition-colors ${
                  value === opt ? selBg : `${textCol} ${hoverBg}`
                }`}
              >
                {opt}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function KPICard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string | null }) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const grad = isDark ? 'from-cyan-500/10 to-blue-500/10 border-cyan-500/30' : 'from-amber-500/10 to-orange-500/10 border-amber-300';
  const iconBg = isDark ? 'bg-cyan-500/20 text-cyan-400' : 'bg-amber-100 text-amber-700';
  const muted = isDark ? 'text-gray-400' : 'text-gray-600';

  return (
    <div className={`bg-gradient-to-br ${grad} border rounded-xl p-4`}>
      <div className="flex items-start justify-between mb-3">
        <div className={`p-2 rounded-lg ${iconBg}`}>{icon}</div>
      </div>
      {value === null
        ? <div className="h-8 w-24 animate-pulse bg-white/10 rounded mb-1" />
        : <p className="text-2xl font-bold mb-1">{value}</p>
      }
      <p className={`text-xs ${muted}`}>{label}</p>
    </div>
  );
}
