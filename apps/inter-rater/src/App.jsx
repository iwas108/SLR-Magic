import React, { useState, useEffect } from 'react';
import Dashboard from './components/Dashboard';
import ImportWorkflow from './components/ImportWorkflow';
import ReviewScreen from './components/ReviewScreen';
import PreScreen from './components/PreScreen';
import ConsensusWorkbench from './components/ConsensusWorkbench';
import { StorageService } from './StorageService';
import { Network, GitMerge, LayoutGrid, Upload } from 'lucide-react';
import EcosystemModal from './components/modals/EcosystemModal';

function App() {
  const [theme, setTheme] = useState('system');
  const [themeLoaded, setThemeLoaded] = useState(false);
  const [currentView, setCurrentView] = useState('dashboard');
  const [viewParams, setViewParams] = useState({});
  const [isEcosystemOpen, setIsEcosystemOpen] = useState(false);

  useEffect(() => {
    const loadTheme = async () => {
      const savedTheme = await StorageService.getConfig('theme', 'system');
      setTheme(savedTheme);
      setThemeLoaded(true);
    };
    loadTheme();
  }, []);

  useEffect(() => {
    if (!themeLoaded) return;

    const applyTheme = () => {
      const root = document.documentElement;
      if (theme === 'dark') {
        root.classList.add('dark');
        root.classList.remove('light');
      } else if (theme === 'light') {
        root.classList.add('light');
        root.classList.remove('dark');
      } else {
        const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (isDark) {
          root.classList.add('dark');
          root.classList.remove('light');
        } else {
          root.classList.add('light');
          root.classList.remove('dark');
        }
      }
    };

    applyTheme();

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemChange = () => {
      if (theme === 'system') applyTheme();
    };

    mediaQuery.addEventListener('change', handleSystemChange);
    return () => mediaQuery.removeEventListener('change', handleSystemChange);
  }, [theme, themeLoaded]);

  const handleThemeChange = async (newTheme) => {
    setTheme(newTheme);
    await StorageService.setConfig('theme', newTheme);
  };

  const handleNavigate = (view, params = {}) => {
    setCurrentView(view);
    setViewParams(params);
    window.scrollTo(0, 0);
  };

  return (
    <div
      className={`App bg-background text-foreground min-h-screen transition-colors duration-200 flex flex-col ${
        currentView === 'review' ? 'h-screen overflow-hidden' : 'pb-12'
      }`}
    >
      {currentView !== 'review' && (
        <nav className="bg-card border-b border-border mb-5 h-11 flex items-center shrink-0">
          <div className="max-w-6xl w-full mx-auto px-5 flex flex-wrap justify-between items-center gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="text-[13px] font-semibold tracking-tight text-foreground cursor-pointer"
                onClick={() => handleNavigate('dashboard')}
              >
                SLR-Magic Inter-Rater
              </span>
              <div
                title={`Compiled on: ${typeof __BUILD_TIME__ !== 'undefined' ? new Date(__BUILD_TIME__).toLocaleString() : 'N/A'}`}
                className="px-1.5 py-0.5 rounded-md bg-secondary border border-border text-[11px] font-mono font-medium text-muted-foreground flex items-center gap-1 cursor-help"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.0.0'}</span>
              </div>

              <div className="hidden md:flex items-center gap-0.5 ml-2 bg-secondary p-0.5 rounded-md border border-border">
                <button
                  type="button"
                  onClick={() => handleNavigate('dashboard')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
                    currentView === 'dashboard'
                      ? 'bg-card text-foreground shadow-2xs border border-border'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('import')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
                    currentView === 'import'
                      ? 'bg-card text-foreground shadow-2xs border border-border'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import Bundle
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('consensus')}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-xs font-medium transition-colors cursor-pointer ${
                    currentView === 'consensus'
                      ? 'bg-card text-foreground shadow-2xs border border-border'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  Consensus & IRR
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsEcosystemOpen(true)}
                className="flex items-center gap-1.5 bg-card text-foreground border border-border rounded-md px-2.5 py-1 text-xs font-medium hover:bg-secondary cursor-pointer"
                title="Ecosystem Hub"
              >
                <Network className="w-3.5 h-3.5 text-primary" />
                <span className="hidden sm:inline">Ecosystem Hub</span>
              </button>

              <select
                aria-label="Color theme"
                value={theme}
                onChange={(e) => handleThemeChange(e.target.value)}
                className="bg-card text-foreground border border-border rounded-md px-2 py-1 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer"
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="system">System</option>
              </select>
            </div>
          </div>
        </nav>
      )}

      {currentView === 'dashboard' && <Dashboard onNavigate={handleNavigate} />}
      {currentView === 'import' && <ImportWorkflow onNavigate={handleNavigate} />}
      {currentView === 'consensus' && <ConsensusWorkbench onNavigate={handleNavigate} />}
      {currentView === 'prescreen' && (
        <PreScreen sessionId={viewParams.sessionId} onNavigate={handleNavigate} />
      )}
      {currentView === 'review' && (
        <ReviewScreen
          sessionId={viewParams.sessionId}
          onNavigate={handleNavigate}
          theme={theme}
          onThemeChange={handleThemeChange}
        />
      )}

      <EcosystemModal
        isOpen={isEcosystemOpen}
        onClose={() => setIsEcosystemOpen(false)}
        currentModuleId="inter-rater"
      />
    </div>
  );
}

export default App;
