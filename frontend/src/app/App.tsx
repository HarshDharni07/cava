import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, NavLink } from 'react-router';
import { Activity, AlertTriangle, BarChart3, Camera, Eye, Home, Moon, Settings, Sun } from 'lucide-react';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { API_BASE_URL } from '../config/api';
import RavenLogo from './components/RavenLogo';
import FeatherBackground from './components/FeatherBackground';
import Overview from './components/Overview';
import LiveMonitoring from './components/LiveMonitoring';
import Detections from './components/Detections';
import SceneUnderstanding from './components/SceneUnderstanding';
import Alerts from './components/Alerts';
import Analytics from './components/Analytics';
import SettingsView from './components/SettingsView';

function AppContent() {
  const { theme, toggleTheme } = useTheme();

  // Fix #8: fetch real camera count from /api/cameras every 30s (retry every 2s while backend boots)
  const [cameraStats, setCameraStats] = useState({ total: 0, online: 0 });
  useEffect(() => {
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const fetch_cameras = () => {
      fetch(`${API_BASE_URL}/api/cameras`)
        .then(r => {
          if (!r.ok) throw new Error('not ready');
          return r.json();
        })
        .then(d => {
          if (!cancelled) setCameraStats({ total: d.total, online: d.online });
        })
        .catch(() => {
          if (!cancelled) {
            retryTimer = setTimeout(fetch_cameras, 2_000);
          }
        });
    };

    fetch_cameras();
    const interval = setInterval(fetch_cameras, 30_000);
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      clearInterval(interval);
    };
  }, []);

  return (
    <div className={`flex h-screen print:h-auto print:block ${
      theme === 'dark'
        ? 'bg-[#05050A] text-white'
        : 'bg-[#FFFBF5] text-gray-900'
    } relative overflow-hidden print:overflow-visible`}>
      <FeatherBackground />

      {/* Sidebar */}
      <aside className={`print:hidden w-64 ${
        theme === 'dark'
          ? 'bg-[#0F131D] border-cyan-500/20'
          : 'bg-white border-amber-200'
      } border-r flex flex-col relative z-10`}>
        <div className={`border-b ${
          theme === 'dark' ? 'border-cyan-500/20' : 'border-amber-200'
        }`}>
          <RavenLogo size="full" />
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          <NavItem to="/" icon={<Home className="w-5 h-5" />} label="Overview" />
          <NavItem to="/monitoring" icon={<Camera className="w-5 h-5" />} label="Live Monitoring" />
          <NavItem to="/detections" icon={<Activity className="w-5 h-5" />} label="Detections" />
          <NavItem to="/scene" icon={<Eye className="w-5 h-5" />} label="Scene Understanding" />
          <NavItem to="/alerts" icon={<AlertTriangle className="w-5 h-5" />} label="Alerts" />
          <NavItem to="/analytics" icon={<BarChart3 className="w-5 h-5" />} label="Analytics" />
          <NavItem to="/settings" icon={<Settings className="w-5 h-5" />} label="Settings" />
        </nav>

        <div className={`p-4 border-t ${
          theme === 'dark' ? 'border-cyan-500/20' : 'border-amber-200'
        }`}>
          <button
            onClick={toggleTheme}
            className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg transition-all ${
              theme === 'dark'
                ? 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-400'
                : 'bg-amber-100 hover:bg-amber-200 text-amber-700'
            }`}
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-4 h-4" />
                <span className="text-sm font-medium">Light Mode</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4" />
                <span className="text-sm font-medium">Dark Mode</span>
              </>
            )}
          </button>

          <div className={`text-xs mt-4 ${
            theme === 'dark' ? 'text-gray-400' : 'text-gray-600'
          }`}>
            <div className="flex justify-between mb-1">
              <span>System Status</span>
              <span className="text-green-500">ONLINE</span>
            </div>
            <div className="flex justify-between">
              <span>Active Cameras</span>
              <span className={theme === 'dark' ? 'text-cyan-400' : 'text-amber-600'}>
                {cameraStats.online}/{cameraStats.total}
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-auto relative z-10 print:overflow-visible print:h-auto">
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/monitoring" element={<LiveMonitoring />} />
          <Route path="/detections" element={<Detections />} />
          <Route path="/scene" element={<SceneUnderstanding />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/settings" element={<SettingsView />} />
        </Routes>
      </main>
    </div>
  );
}

function NavItem({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  const { theme } = useTheme();

  return (
    <NavLink
      to={to}
      className={({ isActive }) => {
        if (theme === 'dark') {
          return `flex items-center gap-3 px-4 py-3 rounded-lg transition-all ${
            isActive
              ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
              : 'text-gray-400 hover:bg-white/5 hover:text-white'
          }`;
        } else {
          return `flex items-center gap-3 px-4 py-3 rounded-lg transition-all ${
            isActive
              ? 'bg-amber-100 text-amber-700 border border-amber-300'
              : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
          }`;
        }
      }}
    >
      {icon}
      <span className="text-sm font-medium">{label}</span>
    </NavLink>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </ThemeProvider>
  );
}
