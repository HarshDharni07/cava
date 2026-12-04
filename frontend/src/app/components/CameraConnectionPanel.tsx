import { useEffect, useState, useCallback } from 'react';
import { Usb, Wifi, Monitor, CheckCircle2, XCircle, AlertCircle, Loader2, RefreshCw, Radio } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { API_BASE_URL } from '../../config/api';

const API = API_BASE_URL;

type Mode = 'usb' | 'wifi' | 'laptop';
type AdbStatus = 'authorized' | 'unauthorized' | 'no_device' | 'adb_missing' | 'timeout' | 'checking' | 'idle';

interface CameraStatus {
  mode: Mode;
  source: string;
  wifi_ip: string | null;
}

interface AdbState {
  status: AdbStatus;
  device?: string;
  port_forwarded?: boolean;
  message: string;
}

interface SwitchResult {
  success: boolean;
  status: string;
  message: string;
  steps?: string[];
}

export default function CameraConnectionPanel() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const panel = isDark ? 'bg-[#0F131D] border-cyan-500/20' : 'bg-white border-amber-200';
  const accent = isDark ? 'cyan' : 'amber';
  const accentText = isDark ? 'text-cyan-400' : 'text-amber-600';
  const accentBg = isDark ? 'bg-cyan-500/10 border-cyan-500/30' : 'bg-amber-50 border-amber-200';
  const muted = isDark ? 'text-gray-400' : 'text-gray-500';

  const [currentMode, setCurrentMode] = useState<Mode>('usb');
  const [currentSource, setCurrentSource] = useState('');
  const [selectedMode, setSelectedMode] = useState<Mode>('usb');
  const [wifiIp, setWifiIp] = useState('');
  const [adb, setAdb] = useState<AdbState>({ status: 'idle', message: '' });
  const [switchResult, setSwitchResult] = useState<SwitchResult | null>(null);
  const [switching, setSwitching] = useState(false);
  const [loadingAdb, setLoadingAdb] = useState(false);

  // Load current camera mode from DB on mount
  useEffect(() => {
    fetch(`${API}/api/camera/mode`)
      .then(r => r.json())
      .then((d: CameraStatus) => {
        setCurrentMode(d.mode);
        setSelectedMode(d.mode);
        setCurrentSource(d.source);
        if (d.wifi_ip) setWifiIp(d.wifi_ip);
      })
      .catch(() => {});
  }, []);

  const checkAdb = useCallback(async () => {
    setLoadingAdb(true);
    setAdb({ status: 'checking', message: 'Checking USB device...' });
    try {
      const r = await fetch(`${API}/api/camera/adb/status`);
      const d = await r.json();
      setAdb(d);
    } catch {
      setAdb({ status: 'timeout', message: 'Could not reach backend.' });
    } finally {
      setLoadingAdb(false);
    }
  }, []);

  // Auto-check ADB when USB tab is selected
  useEffect(() => {
    if (selectedMode === 'usb') checkAdb();
  }, [selectedMode, checkAdb]);

  const handleSwitch = async () => {
    setSwitching(true);
    setSwitchResult(null);
    try {
      const body: any = { mode: selectedMode };
      if (selectedMode === 'wifi') body.wifi_ip = wifiIp.trim();

      const r = await fetch(`${API}/api/camera/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json();

      if (!r.ok) {
        setSwitchResult({ success: false, status: 'error', message: d.detail?.message || JSON.stringify(d.detail) });
      } else {
        setSwitchResult(d);
        if (d.success) {
          setCurrentMode(selectedMode);
          setCurrentSource(d.source);
        }
      }
    } catch (e: any) {
      setSwitchResult({ success: false, status: 'error', message: 'Network error — is the backend running?' });
    } finally {
      setSwitching(false);
    }
  };

  const modes: { id: Mode; label: string; icon: React.ReactNode; desc: string }[] = [
    {
      id: 'usb',
      label: 'USB (DroidCam)',
      icon: <Usb className="w-5 h-5" />,
      desc: 'Phone connected via USB cable. Fastest & most reliable.',
    },
    {
      id: 'wifi',
      label: 'Wi-Fi (DroidCam)',
      icon: <Wifi className="w-5 h-5" />,
      desc: 'Phone on the same network. No cable needed.',
    },
    {
      id: 'laptop',
      label: 'Laptop Webcam',
      icon: <Monitor className="w-5 h-5" />,
      desc: 'Use the built-in laptop camera (index 0).',
    },
  ];

  const adbStatusIcon = () => {
    if (loadingAdb) return <Loader2 className="w-4 h-4 animate-spin text-blue-400" />;
    switch (adb.status) {
      case 'authorized': return <CheckCircle2 className="w-4 h-4 text-green-400" />;
      case 'unauthorized': return <AlertCircle className="w-4 h-4 text-yellow-400" />;
      case 'no_device': return <XCircle className="w-4 h-4 text-red-400" />;
      case 'adb_missing': return <XCircle className="w-4 h-4 text-red-400" />;
      default: return <Radio className="w-4 h-4 text-gray-400" />;
    }
  };

  const adbStatusColor = () => {
    switch (adb.status) {
      case 'authorized': return 'text-green-400';
      case 'unauthorized': return 'text-yellow-400';
      case 'no_device': case 'adb_missing': return 'text-red-400';
      default: return 'text-gray-400';
    }
  };

  return (
    <div className="space-y-6">
      {/* Current Status Banner */}
      <div className={`rounded-xl p-4 border flex items-center justify-between ${
        currentMode === 'usb'
          ? isDark ? 'bg-cyan-500/10 border-cyan-500/30' : 'bg-cyan-50 border-cyan-200'
          : currentMode === 'wifi'
          ? isDark ? 'bg-blue-500/10 border-blue-500/30' : 'bg-blue-50 border-blue-200'
          : isDark ? 'bg-purple-500/10 border-purple-500/30' : 'bg-purple-50 border-purple-200'
      }`}>
        <div className="flex items-center gap-3">
          <div className={`w-2.5 h-2.5 rounded-full animate-pulse ${
            currentMode === 'usb' ? 'bg-cyan-400' : currentMode === 'wifi' ? 'bg-blue-400' : 'bg-purple-400'
          }`} />
          <div>
            <p className="text-sm font-semibold">
              Active: {modes.find(m => m.id === currentMode)?.label}
            </p>
            <p className={`text-xs font-mono mt-0.5 ${muted}`}>{currentSource || 'Not set'}</p>
          </div>
        </div>
      </div>

      {/* Mode Selector */}
      <div className={`${panel} border rounded-xl p-6`}>
        <h3 className={`font-semibold mb-4 flex items-center gap-2 text-sm`}>
          <Radio className={`w-4 h-4 ${accentText}`} />
          Camera Connection Mode
        </h3>

        <div className="grid grid-cols-3 gap-3 mb-6">
          {modes.map(m => (
            <button
              key={m.id}
              onClick={() => setSelectedMode(m.id)}
              className={`p-4 rounded-xl border text-left transition-all ${
                selectedMode === m.id
                  ? isDark
                    ? 'bg-cyan-500/15 border-cyan-500/50 text-cyan-300'
                    : 'bg-amber-50 border-amber-400 text-amber-700'
                  : isDark
                  ? 'bg-white/5 border-white/10 hover:border-white/20'
                  : 'bg-gray-50 border-gray-200 hover:border-gray-300'
              }`}
            >
              <div className={`mb-2 ${selectedMode === m.id ? accentText : muted}`}>{m.icon}</div>
              <p className="text-sm font-semibold">{m.label}</p>
              <p className={`text-xs mt-1 leading-tight ${muted}`}>{m.desc}</p>
            </button>
          ))}
        </div>

        {/* USB Panel */}
        {selectedMode === 'usb' && (
          <div className={`rounded-lg border p-4 space-y-3 ${accentBg}`}>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">ADB Device Status</span>
              <button onClick={checkAdb} disabled={loadingAdb} className={`text-xs flex items-center gap-1 px-2 py-1 rounded-md transition-all ${isDark ? 'bg-white/10 hover:bg-white/20' : 'bg-gray-100 hover:bg-gray-200'}`}>
                <RefreshCw className={`w-3 h-3 ${loadingAdb ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            <div className="flex items-start gap-3">
              <div className="mt-0.5">{adbStatusIcon()}</div>
              <div>
                <p className={`text-sm font-medium ${adbStatusColor()}`}>
                  {adb.status === 'checking' ? 'Checking...' :
                   adb.status === 'authorized' ? 'Device Authorized ✓' :
                   adb.status === 'unauthorized' ? 'Device Unauthorized' :
                   adb.status === 'no_device' ? 'No Device Detected' :
                   adb.status === 'adb_missing' ? 'ADB Not Installed' :
                   'Not Checked'}
                </p>
                <p className={`text-xs mt-0.5 ${muted}`}>{adb.message}</p>
                {adb.device && <p className={`text-xs font-mono mt-1 ${accentText}`}>ID: {adb.device}</p>}
                {adb.status === 'authorized' && adb.port_forwarded && (
                  <p className="text-xs text-green-400 mt-1">✓ Port 4747 already forwarded</p>
                )}
              </div>
            </div>
            {adb.status === 'unauthorized' && (
              <div className={`text-xs rounded-lg p-3 space-y-1 ${isDark ? 'bg-yellow-500/10 border border-yellow-500/20' : 'bg-yellow-50 border border-yellow-200'}`}>
                <p className="font-semibold text-yellow-400">Fix it in 3 steps:</p>
                <p className={muted}>1. Unlock your phone and look for an "Allow USB Debugging?" popup.</p>
                <p className={muted}>2. If no popup, open terminal: <code className={`${isDark ? 'bg-white/10' : 'bg-gray-100'} px-1 rounded`}>sudo killall adb && adb devices</code></p>
                <p className={muted}>3. Tap Allow on your phone, then click "Connect via USB" below.</p>
              </div>
            )}
            {adb.status === 'adb_missing' && (
              <div className={`text-xs rounded-lg p-3 ${isDark ? 'bg-red-500/10 border border-red-500/20' : 'bg-red-50 border border-red-200'}`}>
                <p className="font-semibold text-red-400">Install ADB (Android Platform Tools):</p>
                <code className={`${isDark ? 'bg-white/10' : 'bg-gray-100'} px-2 py-1 rounded block mt-1`}>winget install Google.PlatformTools  (or: sudo apt install adb)</code>
                <p className={`mt-1.5 text-xs ${muted}`}>Alternatively, use <b>Laptop Webcam</b> or <b>Wi-Fi (DroidCam)</b> which require no USB/ADB setup.</p>
              </div>
            )}
          </div>
        )}

        {/* WiFi Panel */}
        {selectedMode === 'wifi' && (
          <div className={`rounded-lg border p-4 space-y-3 ${accentBg}`}>
            <p className="text-sm font-medium">DroidCam Wi-Fi IP Address</p>
            <p className={`text-xs ${muted}`}>Open the DroidCam app on your phone. The Wi-Fi IP is shown on its main screen.</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={wifiIp}
                onChange={e => setWifiIp(e.target.value)}
                placeholder="e.g. 192.168.1.214"
                className={`flex-1 px-3 py-2 rounded-lg text-sm border font-mono outline-none focus:ring-2 ${
                  isDark
                    ? 'bg-white/5 border-white/10 focus:ring-cyan-500/40 focus:border-cyan-500/50'
                    : 'bg-white border-gray-200 focus:ring-amber-400/40 focus:border-amber-400'
                }`}
              />
            </div>
          </div>
        )}

        {/* Laptop Panel */}
        {selectedMode === 'laptop' && (
          <div className={`rounded-lg border p-4 ${accentBg}`}>
            <p className={`text-sm ${muted}`}>The built-in laptop webcam (index 0) will be used. No additional setup needed.</p>
          </div>
        )}

        {/* Switch Button */}
        <button
          onClick={handleSwitch}
          disabled={switching || (selectedMode === 'wifi' && !wifiIp.trim())}
          className={`mt-4 w-full py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all text-white disabled:opacity-50 ${
            isDark ? 'bg-cyan-600 hover:bg-cyan-700' : 'bg-amber-500 hover:bg-amber-600'
          }`}
        >
          {switching ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          {switching ? 'Connecting...' :
           selectedMode === 'usb' ? 'Connect via USB' :
           selectedMode === 'wifi' ? 'Connect via Wi-Fi' :
           'Use Laptop Webcam'}
        </button>

        {/* Result */}
        {switchResult && (
          <div className={`mt-3 p-3 rounded-lg border text-sm ${
            switchResult.success
              ? isDark ? 'bg-green-500/10 border-green-500/30' : 'bg-green-50 border-green-200'
              : isDark ? 'bg-red-500/10 border-red-500/30' : 'bg-red-50 border-red-200'
          }`}>
            <div className="flex items-start gap-2">
              {switchResult.success
                ? <CheckCircle2 className="w-4 h-4 text-green-400 mt-0.5 shrink-0" />
                : <XCircle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />}
              <div>
                <p className={switchResult.success ? 'text-green-400' : 'text-red-400'}>{switchResult.message}</p>
                {switchResult.success && (
                  <p className={`text-xs mt-1 ${muted}`}>
                    ✓ Saved to database · Pipeline restarted with new source.
                    {selectedMode === 'usb' ? ' Keep DroidCam open on your phone.' : ''}
                  </p>
                )}
                {switchResult.steps && (
                  <ul className={`text-xs mt-2 space-y-0.5 ${muted}`}>
                    {switchResult.steps.map((s, i) => <li key={i}>· {s}</li>)}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
