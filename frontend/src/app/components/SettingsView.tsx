/**
 * SettingsView.tsx — CAVA v1
 *
 * All tabs are now live and wired to GET/PATCH /api/settings.
 * A single `useSettings` hook at the top of the component fetches once on
 * mount and provides a `patch(key, value)` callback that:
 *   1. Optimistically updates local state immediately
 *   2. PATCHes the backend
 *   3. Reverts on network failure
 *
 * Changes made here take effect in the pipeline instantly — no restart needed.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Activity, Bell, Camera, Database, Download, Gauge,
  Lock, Palette, Power, RefreshCw, Save, Server,
  Shield, Sliders, CheckCircle, AlertCircle,
} from 'lucide-react';
import * as Switch from '@radix-ui/react-switch';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL } from '../../config/api';
import CameraConnectionPanel from './CameraConnectionPanel';

const API = `${API_BASE_URL}/api`;

const tabs = [
  { id: 'system',      label: 'System',      icon: <Sliders  className="w-4 h-4" /> },
  { id: 'cameras',     label: 'Cameras',     icon: <Camera   className="w-4 h-4" /> },
  { id: 'detection',   label: 'Detection',   icon: <Gauge    className="w-4 h-4" /> },
  { id: 'alerts',      label: 'Alerts',      icon: <Bell     className="w-4 h-4" /> },
  { id: 'storage',     label: 'Storage',     icon: <Database className="w-4 h-4" /> },
  { id: 'security',    label: 'Security',    icon: <Shield   className="w-4 h-4" /> },
  { id: 'display',     label: 'Display',     icon: <Palette  className="w-4 h-4" /> },
  { id: 'performance', label: 'Performance', icon: <Activity className="w-4 h-4" /> },
  { id: 'advanced',    label: 'Advanced',    icon: <Lock     className="w-4 h-4" /> },
];

// ── Reusable toggle row ───────────────────────────────────────────────────────
function ToggleRow({
  label, description, settingKey, settings, patch, isDark,
}: {
  label: string;
  description: string;
  settingKey: string;
  settings: Record<string, any>;
  patch: (key: string, value: any) => void;
  isDark: boolean;
}) {
  const checked = !!settings[settingKey];
  return (
    <div className={`flex items-start justify-between p-3 rounded-lg transition-all ${
      isDark ? 'bg-white/5 hover:bg-white/10' : 'bg-gray-50 hover:bg-gray-100'
    }`}>
      <div className="flex-1 pr-4">
        <p className="text-sm font-medium">{label}</p>
        <p className={`text-xs mt-0.5 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>{description}</p>
      </div>
      <Switch.Root
        checked={checked}
        onCheckedChange={v => patch(settingKey, v)}
        className={`shrink-0 w-11 h-6 rounded-full transition-colors ${
          checked ? (isDark ? 'bg-cyan-500' : 'bg-amber-500') : 'bg-gray-600'
        }`}
      >
        <Switch.Thumb className={`block w-5 h-5 bg-white rounded-full transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-0.5'
        }`} />
      </Switch.Root>
    </div>
  );
}

// ── Numeric slider row ────────────────────────────────────────────────────────
function SliderRow({
  label, description, settingKey, min, max, step, unit,
  settings, patch, isDark,
}: {
  label: string; description: string; settingKey: string;
  min: number; max: number; step: number; unit: string;
  settings: Record<string, any>; patch: (k: string, v: any) => void; isDark: boolean;
}) {
  const rawVal = settings[settingKey] ?? min;
  const val = typeof rawVal === 'number' ? rawVal : parseFloat(rawVal);
  const accent = isDark ? 'text-cyan-400' : 'text-amber-600';
  const muted  = isDark ? 'text-gray-400' : 'text-gray-600';
  return (
    <div className={`p-3 rounded-lg ${isDark ? 'bg-white/5' : 'bg-gray-50'}`}>
      <div className="flex items-center justify-between mb-2">
        <div>
          <p className="text-sm font-medium">{label}</p>
          <p className={`text-xs mt-0.5 ${muted}`}>{description}</p>
        </div>
        <span className={`text-base font-bold ${accent}`}>{val}{unit}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step}
        value={val}
        onChange={e => patch(settingKey, step < 1 ? parseFloat(e.target.value) : parseInt(e.target.value))}
        className="w-full h-2 rounded-full appearance-none cursor-pointer"
        style={{ accentColor: isDark ? '#06B6D4' : '#D97706' }}
      />
      <div className={`flex justify-between text-[10px] mt-1 ${muted}`}>
        <span>{min}{unit}</span><span>{max}{unit}</span>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function SettingsView() {
  const [activeTab, setActiveTab] = useState('system');
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const bg       = isDark ? 'bg-[#05050A]'                         : 'bg-[#FFFBF5]';
  const panel    = isDark ? 'bg-[#0F131D] border-cyan-500/20'      : 'bg-white border-amber-200';
  const muted    = isDark ? 'text-gray-400'                         : 'text-gray-600';
  const accent   = isDark ? 'text-cyan-400'                         : 'text-amber-600';
  const accentBg = isDark ? 'bg-cyan-600 hover:bg-cyan-700'        : 'bg-amber-600 hover:bg-amber-700';

  // ── Shared settings state ─────────────────────────────────────────────────
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [loading,  setLoading]  = useState(true);
  const [saveMsg,  setSaveMsg]  = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // System info state (sidebar)
  const [health,  setHealth]  = useState<any>(null);
  const [uptime,  setUptime]  = useState<any>(null);
  const [cameras, setCameras] = useState<any>(null);

  const fetchSettings = useCallback(async () => {
    try {
      const r = await fetch(`${API}/settings`);
      const d = await r.json();
      setSettings(d);
      setLoading(false);
    } catch {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
    // System info
    const refresh = () => {
      fetch(`${API}/system/health`).then(r => r.json()).then(setHealth).catch(() => {});
      fetch(`${API}/system/uptime`).then(r => r.json()).then(setUptime).catch(() => {});
      fetch(`${API}/cameras`).then(r => r.json()).then(setCameras).catch(() => {});
    };
    refresh();
    const iv = setInterval(refresh, 30_000);
    return () => clearInterval(iv);
  }, [fetchSettings]);

  // Optimistic patch
  const patch = useCallback(async (key: string, value: any) => {
    const prev = settings[key];
    setSettings(s => ({ ...s, [key]: value }));
    setSaveMsg('saving');
    try {
      const res = await fetch(`${API}/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      });
      const updated = await res.json();
      setSettings(updated);
      setSaveMsg('saved');
      setTimeout(() => setSaveMsg('idle'), 2000);
    } catch {
      setSettings(s => ({ ...s, [key]: prev }));
      setSaveMsg('error');
      setTimeout(() => setSaveMsg('idle'), 3000);
    }
  }, [settings]);

  const resetToDefaults = async () => {
    try {
      const res = await fetch(`${API}/settings/reset`, { method: 'POST' });
      const d = await res.json();
      setSettings(d);
      setSaveMsg('saved');
      setTimeout(() => setSaveMsg('idle'), 2000);
    } catch {
      setSaveMsg('error');
      setTimeout(() => setSaveMsg('idle'), 3000);
    }
  };

  const exportConfig = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cava-settings-${new Date().toISOString().slice(0,10)}.json`;
    a.click();
  };

  const exportRawData = async () => {
    try {
      setSaveMsg('saving');
      const res = await fetch(`${API}/settings/export-data?days=30`);
      const data = await res.json();
      
      let csv = `CAVA Raw Data Export (Last 30 Days)\n\n`;
      
      csv += `--- DETECTIONS ---\n`;
      if (data.detections && data.detections.length) {
         csv += Object.keys(data.detections[0]).join(',') + '\n';
         data.detections.forEach((d: any) => csv += Object.values(d).join(',') + '\n');
      } else {
         csv += `No detection data\n`;
      }
      
      csv += `\n--- SCENES ---\n`;
      if (data.scenes && data.scenes.length) {
         csv += Object.keys(data.scenes[0]).join(',') + '\n';
         data.scenes.forEach((s: any) => csv += Object.values(s).join(',') + '\n');
      } else {
         csv += `No scene data\n`;
      }
      
      csv += `\n--- ALERTS ---\n`;
      if (data.alerts && data.alerts.length) {
         csv += Object.keys(data.alerts[0]).join(',') + '\n';
         data.alerts.forEach((a: any) => csv += Object.values(a).join(',') + '\n');
      } else {
         csv += `No alert data\n`;
      }

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `cava_raw_export_${new Date().toISOString().slice(0,10)}.csv`;
      a.click();
      setSaveMsg('saved');
      setTimeout(() => setSaveMsg('idle'), 2000);
    } catch (e) {
      setSaveMsg('error');
      setTimeout(() => setSaveMsg('idle'), 2000);
    }
  };

  // ── Tab sections ──────────────────────────────────────────────────────────
  const tp = { settings, patch, isDark, panelClass: panel };

  const renderTab = () => {
    if (loading) return (
      <div className={`${panel} border rounded-xl p-12 text-center`}>
        <p className={`text-sm animate-pulse ${muted}`}>Loading settings…</p>
      </div>
    );

    switch (activeTab) {
      // ── Cameras ────────────────────────────────────────────────────────────
      case 'cameras':
        return <CameraConnectionPanel />;

      // ── Detection ─────────────────────────────────────────────────────────
      case 'detection': return (
        <>
          <Section title="Detection Engine" icon={<Gauge className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <ToggleRow label="Master Detection Switch"   description="Global on/off for all AI object detection"                              settingKey="detection_enabled"      {...tp} />
            <ToggleRow label="Scene Analysis (ResNet18)" description="Classify environment using Places365 every 60 frames — uses extra CPU" settingKey="scene_analysis_enabled" {...tp} />
          </Section>
          <Section title="Object Classes" icon={<Activity className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <ToggleRow label="People"                  description="Detect and track persons (priority tier 1)"              settingKey="enable_person" {...tp} />
            <ToggleRow label="Laptops / Keyboards"     description="Workspace objects — Laptop Work interaction (tier 2)"    settingKey="enable_laptop" {...tp} />
            <ToggleRow label="Phones"                  description="Mobile phone detection — Phone Usage interaction (tier 2)" settingKey="enable_phone"  {...tp} />
            <ToggleRow label="Books"                   description="Book detection — Reading interaction (tier 3)"           settingKey="enable_book"   {...tp} />
            <ToggleRow label="Chairs / Couches"        description="Seating objects — Seated Idle logic (tier 3)"           settingKey="enable_chair"  {...tp} />
          </Section>
          <Section title="Confidence Threshold" icon={<Sliders className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <div className={`p-3 rounded-lg ${isDark ? 'bg-white/5' : 'bg-gray-50'}`}>
              <div className="flex items-center justify-between mb-2">
                <div>
                  <p className="text-sm font-medium">YOLO Confidence Threshold</p>
                  <p className={`text-xs mt-0.5 ${muted}`}>Minimum detection confidence. Each tier applies a per-class multiplier on top of this.</p>
                </div>
                <span className={`text-base font-bold ${accent}`}>{Math.round((settings.confidence_threshold ?? 0.5) * 100)}%</span>
              </div>
              <input
                type="range" min={10} max={90} step={5}
                value={Math.round((settings.confidence_threshold ?? 0.5) * 100)}
                onChange={e => patch('confidence_threshold', parseInt(e.target.value) / 100)}
                className="w-full h-2 rounded-full appearance-none cursor-pointer"
                style={{ accentColor: isDark ? '#06B6D4' : '#D97706' }}
              />
              <div className={`flex justify-between text-[10px] mt-1 ${muted}`}>
                <span>10% — more detections</span><span>90% — higher quality only</span>
              </div>
            </div>
            <p className={`text-xs ${muted} px-1`}>
              Tiers: person 0.75×, workspace objects 0.90×, context objects 1.00×, noise objects 1.25×
            </p>
          </Section>

        </>
      );

      // ── Alerts ────────────────────────────────────────────────────────────
      case 'alerts': return (
        <>
          <Section title="Alert Rules" icon={<Bell className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <SliderRow label="Alert Cooldown" description="Suppress duplicate alerts of the same type within N minutes"
              settingKey="alert_cooldown_minutes" min={1} max={60} step={1} unit=" min" {...tp} />
          </Section>
          <Section title="Notification Channels" icon={<Bell className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <ToggleRow label="Email Notifications"   description="Send critical alerts to the registered email address"          settingKey="email_notifications"   {...tp} />
            <ToggleRow label="SMS Alerts"            description="Send urgent notifications via SMS"                             settingKey="sms_alerts"            {...tp} />
            <ToggleRow label="Desktop Notifications" description="Show browser notifications when alerts are triggered"          settingKey="desktop_notifications" {...tp} />
            <ToggleRow label="Sound Alerts"          description="Play a sound when a critical alert fires"                      settingKey="sound_alerts"          {...tp} />
          </Section>
        </>
      );

      // ── Storage ───────────────────────────────────────────────────────────
      case 'storage': return (
        <Section title="Storage & Retention" icon={<Database className={`w-5 h-5 ${accent}`} />} panel={panel}>
          <ToggleRow label="Auto-delete Old Records"  description="Remove detection records older than 30 days automatically"  settingKey="auto_delete_old_records"  {...tp} />
          <ToggleRow label="Compress Archived Frames" description="Apply JPEG compression to stored frames"                    settingKey="compress_archived_frames" {...tp} />
          <ToggleRow label="Keep Alert History"       description="Retain alert records beyond the normal retention window"    settingKey="keep_alert_history"       {...tp} />
          <ToggleRow label="Weekly CSV Export"        description="Automatically export detection data to CSV every Sunday"    settingKey="weekly_csv_export"        {...tp} />
          
          <div className={`mt-4 pt-4 border-t ${isDark ? 'border-cyan-500/20' : 'border-amber-200'}`}>
            <h4 className="text-sm font-medium mb-3">Manual Data Export</h4>
            <button 
              onClick={exportRawData} 
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${
                isDark 
                  ? 'bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30' 
                  : 'bg-amber-100 hover:bg-amber-200 text-amber-700 border border-amber-300'
              }`}
            >
              <Download className="w-4 h-4" /> Download Raw Database (CSV)
            </button>
            <p className={`text-xs mt-2 ${muted}`}>
              Downloads the raw database records (Detections, Scenes, Alerts) for the last 30 days in a multi-section CSV format.
            </p>
          </div>
        </Section>
      );

      // ── Security ──────────────────────────────────────────────────────────
      case 'security': return (
        <Section title="Security Settings" icon={<Shield className={`w-5 h-5 ${accent}`} />} panel={panel}>
          <ToggleRow label="Require Authentication" description="Protect the dashboard with a login screen"                 settingKey="require_authentication" {...tp} />
          <ToggleRow label="API Key Protection"     description="Require API key header for all backend endpoints"          settingKey="api_key_protection"     {...tp} />
          <ToggleRow label="Audit Logging"          description="Log all system access and configuration changes to the DB" settingKey="audit_logging"          {...tp} />
          <ToggleRow label="Encrypt Stored Data"    description="Encrypt detection records and snapshots at rest"           settingKey="encrypt_stored_data"    {...tp} />
        </Section>
      );

      // ── Display ───────────────────────────────────────────────────────────
      case 'display': return (
        <>
          <Section title="Stream Overlay" icon={<Palette className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <ToggleRow label="Show Bounding Boxes"    description="Overlay detection bounding boxes on the live video feed"        settingKey="show_bboxes"           {...tp} />
            <ToggleRow label="Show Confidence Labels" description="Display confidence percentage on each bounding box"             settingKey="show_confidence"       {...tp} />
            <ToggleRow label="Show Track IDs"         description="Display SORT tracker ID (#1, #2…) on each detected object"      settingKey="show_track_ids"        {...tp} />
            <ToggleRow label="Show FPS Counter"       description="Display live FPS overlay on the video feed"                     settingKey="show_fps_overlay"      {...tp} />
            <ToggleRow label="High Contrast Overlay"  description="Increase contrast of bounding box overlay colours"              settingKey="high_contrast_overlay" {...tp} />
          </Section>
          <Section title="Theme" icon={<Palette className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <div className={`flex items-start justify-between p-3 rounded-lg ${isDark ? 'bg-white/5' : 'bg-gray-50'}`}>
              <div className="flex-1 pr-4">
                <p className="text-sm font-medium">Dark Mode</p>
                <p className={`text-xs mt-0.5 ${muted}`}>Toggle dark/light theme for the entire dashboard</p>
              </div>
              <Switch.Root
                checked={isDark}
                onCheckedChange={toggleTheme}
                className={`shrink-0 w-11 h-6 rounded-full transition-colors ${isDark ? 'bg-cyan-500' : 'bg-gray-600'}`}
              >
                <Switch.Thumb className={`block w-5 h-5 bg-white rounded-full transition-transform ${isDark ? 'translate-x-6' : 'translate-x-0.5'}`} />
              </Switch.Root>
            </div>
          </Section>
        </>
      );

      // ── Performance ───────────────────────────────────────────────────────
      case 'performance': return (
        <>
          <Section title="Performance Tuning" icon={<Activity className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <SliderRow label="AI Frame Skip" description="Run YOLO every N frames. Higher = less CPU, lower latency reaction."
              settingKey="ai_frame_skip" min={1} max={30} step={1} unit="f" {...tp} />
            <SliderRow label="Scene Analysis Skip" description="Run ResNet18 scene classifier every N frames. Higher = less CPU."
              settingKey="scene_frame_skip" min={10} max={300} step={10} unit="f" {...tp} />
            <SliderRow label="JPEG Stream Quality" description="JPEG encoding quality for the live stream. Higher = sharper but more bandwidth."
              settingKey="jpeg_quality" min={10} max={95} step={5} unit="%" {...tp} />
          </Section>
          <Section title="Pipeline Options" icon={<Activity className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <ToggleRow label="Low Latency Mode"      description="Reduce frame buffer to 1 for minimal stream delay (may drop frames)" settingKey="low_latency_mode"     {...tp} />
            <ToggleRow label="Background DB Writes"  description="Write detection records every 3 s (async, not per-frame)"            settingKey="background_db_writes" {...tp} />
          </Section>
        </>
      );

      // ── Advanced ──────────────────────────────────────────────────────────
      case 'advanced': return (
        <>
          <Section title="Pipeline Filters" icon={<Lock className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <ToggleRow label="Ghost Person Filter"    description="Remove persons whose bbox overlaps ≥70% with a monitor (removes reflections)" settingKey="ghost_person_filter"          {...tp} />
            <ToggleRow label="NMS Deduplication"      description="Suppress duplicate detections of the same class with IoU > 45%"               settingKey="nms_dedup"                    {...tp} />
            <ToggleRow label="Scene Buffer Smoothing" description="Majority-vote scene label over the last 20 AI frames"                          settingKey="scene_buffer_smoothing"       {...tp} />
            <ToggleRow label="Interaction Smoothing"  description="Majority-vote interaction label over the last 15 frames"                        settingKey="interaction_buffer_smoothing" {...tp} />
          </Section>
          <Section title="Timing" icon={<Lock className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <SliderRow label="Workspace Grace Period" description="Hold 'Laptop Work' label N seconds after YOLO stops seeing workspace objects"
              settingKey="workspace_grace_period" min={0} max={30} step={0.5} unit="s" {...tp} />
          </Section>
        </>
      );

      // ── System ────────────────────────────────────────────────────────────
      default: return (
        <>
          <Section title="System Preferences" icon={<Sliders className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <ToggleRow label="Auto-restart Pipeline"  description="Automatically restart the pipeline if it crashes or exits"       settingKey="auto_restart_pipeline" {...tp} />
            <ToggleRow label="Multi-threading"        description="Process pipeline stages concurrently where possible"             settingKey="multi_threading"       {...tp} />
            <ToggleRow label="Automatic Updates"      description="Download and install system updates automatically"               settingKey="automatic_updates"     {...tp} />
          </Section>
          <Section title="Storage & Retention (quick)" icon={<Database className={`w-5 h-5 ${accent}`} />} panel={panel}>
            <ToggleRow label="Auto-delete Old Records"  description="Remove detection records older than 30 days" settingKey="auto_delete_old_records"  {...tp} />
            <ToggleRow label="Keep Alert History"       description="Retain alert records beyond the retention window" settingKey="keep_alert_history"   {...tp} />
          </Section>
        </>
      );
    }
  };

  // ── System info sidebar ───────────────────────────────────────────────────
  const border = isDark ? 'border-white/5' : 'border-gray-200';
  const infoRows = [
    { label: 'Version',      value: 'v1.0.0' },
    { label: 'Uptime',       value: uptime?.display  ?? '—' },
    { label: 'Cameras',      value: cameras ? `${cameras.online}/${cameras.total}` : '—' },
    { label: 'CPU',          value: health  ? `${health.cpu}%`     : '—' },
    { label: 'Memory',       value: health  ? `${health.memory}%`  : '—' },
    { label: 'Storage',      value: health  ? `${health.storage}%` : '—' },
    { label: 'Health Score', value: health  ? `${health.score}/100`: '—' },
  ];

  return (
    <div className={`p-8 space-y-6 min-h-screen ${bg}`}>

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Settings</h1>
          <p className={`${muted} mt-1 text-sm`}>System configuration and preferences — changes apply instantly</p>
        </div>
        <div className="flex items-center gap-2">
          {/* Save indicator */}
          {saveMsg === 'saving' && (
            <span className={`text-xs flex items-center gap-1 ${muted}`}>
              <RefreshCw className="w-3 h-3 animate-spin" /> Saving…
            </span>
          )}
          {saveMsg === 'saved' && (
            <span className="text-xs flex items-center gap-1 text-green-400">
              <CheckCircle className="w-3 h-3" /> Saved
            </span>
          )}
          {saveMsg === 'error' && (
            <span className="text-xs flex items-center gap-1 text-red-400">
              <AlertCircle className="w-3 h-3" /> Save failed
            </span>
          )}
          <button
            onClick={resetToDefaults}
            className={`px-4 py-2 rounded-lg text-sm transition-all flex items-center gap-2 ${
              isDark ? 'bg-white/10 hover:bg-white/20' : 'bg-gray-100 hover:bg-gray-200'
            }`}
          >
            <RefreshCw className="w-4 h-4" /> Reset to Default
          </button>
          <button
            onClick={fetchSettings}
            className={`px-4 py-2 rounded-lg text-sm transition-all flex items-center gap-2 text-white ${accentBg}`}
          >
            <Save className="w-4 h-4" /> Refresh
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div className={`flex gap-2 border-b pb-2 overflow-x-auto ${isDark ? 'border-cyan-500/20' : 'border-amber-200'}`}>
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === tab.id
                ? isDark
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                  : 'bg-amber-100 text-amber-700 border border-amber-300'
                : muted + (isDark ? ' hover:bg-white/5' : ' hover:bg-gray-50')
            }`}
          >
            {tab.icon}{tab.label}
          </button>
        ))}
      </div>

      {/* Content grid */}
      <div className="grid grid-cols-12 gap-6">

        {/* Main col */}
        <div className="col-span-9 space-y-6">
          {renderTab()}
        </div>

        {/* Sidebar */}
        <div className="col-span-3 space-y-4">

          {/* System info */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
              <Server className={`w-4 h-4 ${accent}`} />
              System Information
            </h3>
            <div className="space-y-0 text-xs">
              {infoRows.map(({ label, value }) => (
                <div key={label} className={`flex items-center justify-between py-1.5 border-b ${border} last:border-0`}>
                  <span className={muted}>{label}</span>
                  <span className="font-medium">{value}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Quick actions */}
          <div className={`${panel} border rounded-xl p-4`}>
            <h3 className="font-semibold mb-3 text-sm">Quick Actions</h3>
            <div className="space-y-2">
              <button
                onClick={exportConfig}
                className={`w-full px-3 py-2 rounded-lg text-xs font-medium transition-all text-left flex items-center gap-2 ${
                  isDark ? 'bg-white/10 hover:bg-white/20' : 'bg-gray-100 hover:bg-gray-200'
                }`}
              >
                <Download className="w-3.5 h-3.5" /> Export Configuration
              </button>
              <button
                onClick={resetToDefaults}
                className={`w-full px-3 py-2 rounded-lg text-xs font-medium transition-all text-left flex items-center gap-2 ${
                  isDark ? 'bg-white/10 hover:bg-white/20' : 'bg-gray-100 hover:bg-gray-200'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reset All Settings
              </button>
              <button className="w-full px-3 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg text-xs font-medium transition-all text-left flex items-center gap-2">
                <Power className="w-3.5 h-3.5" /> Restart Pipeline
              </button>
            </div>
          </div>

          {/* Status badge */}
          <div className={`rounded-xl p-4 border ${
            isDark ? 'bg-gradient-to-br from-green-500/10 to-green-600/10 border-green-500/30' : 'bg-green-100 border-green-300'
          }`}>
            <div className="flex items-center gap-2 mb-1">
              <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
              <span className="text-sm font-semibold text-green-400">All Systems Operational</span>
            </div>
            <p className={`text-xs ${muted}`}>Settings sync instantly · System info refreshes every 30 s</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Section wrapper ───────────────────────────────────────────────────────────
function Section({ title, icon, panel, children }: {
  title: string; icon: React.ReactNode; panel: string; children: React.ReactNode;
}) {
  return (
    <div className={`${panel} border rounded-xl p-6`}>
      <h3 className="font-semibold mb-4 flex items-center gap-2">{icon}{title}</h3>
      <div className="space-y-3">{children}</div>
    </div>
  );
}
