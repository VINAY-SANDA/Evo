import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useLayoutEffect, useState } from 'react';
import Sidebar from './Sidebar';
import Header from './Header';
import ErrorBoundary from '../ErrorBoundary';
import { getApiFailures, runIntelligenceCycle } from '../../services/api';

export default function AppLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [apiFailures, setApiFailures] = useState(() => getApiFailures());
  const [pendingReads, setPendingReads] = useState(0);
  const [intelligenceBanner, setIntelligenceBanner] = useState<{
    signalsDetected: number;
    approvalsQueued: number;
    criticVerdict?: string;
    criticScore?: number;
  } | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const check = async () => {
      const res = await runIntelligenceCycle({ triggerSource: 'app_open' });
      if (!active || !res || res.skipped) return;
      if (res.notificationsCreated > 0 || res.approvalsQueued > 0) {
        setIntelligenceBanner({
          signalsDetected: res.signalsDetected,
          approvalsQueued: res.approvalsQueued,
          criticVerdict: res.criticVerdict,
          criticScore: res.criticScore,
        });
      }
    };
    void check();
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useLayoutEffect(() => {
    if (!mobileNavOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNavOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [mobileNavOpen]);

  const toggleNavigation = () => {
    if (window.matchMedia('(max-width: 768px)').matches) {
      setMobileNavOpen(open => !open);
      return;
    }
    setSidebarCollapsed(collapsed => !collapsed);
  };

  useLayoutEffect(() => {
    const handleApiError = (event: Event) => {
      const detail = (event as CustomEvent<{ endpoint: string; message: string }>).detail;
      setApiFailures(current => [...current.filter(item => item.endpoint !== detail?.endpoint), {
        endpoint: detail?.endpoint || 'unknown',
        message: detail?.message || 'Some information could not be loaded. Check your connection and retry.',
      }]);
    };
    const handleApiSuccess = (event: Event) => {
      const detail = (event as CustomEvent<{ endpoint: string }>).detail;
      setApiFailures(current => current.filter(item => item.endpoint !== detail?.endpoint));
    };
    const handleLoadStart = () => setPendingReads(count => count + 1);
    const handleLoadEnd = () => setPendingReads(count => Math.max(0, count - 1));
    window.addEventListener('evo-api-error', handleApiError);
    window.addEventListener('evo-api-success', handleApiSuccess);
    window.addEventListener('evo-api-load-start', handleLoadStart);
    window.addEventListener('evo-api-load-end', handleLoadEnd);
    return () => {
      window.removeEventListener('evo-api-error', handleApiError);
      window.removeEventListener('evo-api-success', handleApiSuccess);
      window.removeEventListener('evo-api-load-start', handleLoadStart);
      window.removeEventListener('evo-api-load-end', handleLoadEnd);
    };
  }, []);

  return (
    <div className="app-layout">
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        onToggle={toggleNavigation}
        onNavigate={() => setMobileNavOpen(false)}
      />
      {mobileNavOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <main className={`app-main ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
        <Header onToggleSidebar={toggleNavigation} mobileNavOpen={mobileNavOpen} />
        <div className="app-content">
          {intelligenceBanner && location.pathname !== '/notifications' && (
            <section className="card api-error-banner" style={{ borderColor: 'var(--evo-primary)', background: '#edf7f0' }} role="status" aria-live="polite">
              <div>
                <strong>✦ EVO Intelligence detected {intelligenceBanner.signalsDetected} priority signal{intelligenceBanner.signalsDetected > 1 ? 's' : ''}</strong>
                <p>
                  Critic verdict: <b>{intelligenceBanner.criticVerdict || 'approved'}</b> ({intelligenceBanner.criticScore ?? 8}/10)
                  {intelligenceBanner.approvalsQueued > 0 ? ` · ${intelligenceBanner.approvalsQueued} proposal(s) awaiting your approval.` : '.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button className="btn btn-primary btn-sm" onClick={() => { setIntelligenceBanner(null); navigate('/notifications'); }}>
                  Review Alerts
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setIntelligenceBanner(null)}>
                  Dismiss
                </button>
              </div>
            </section>
          )}
          {apiFailures.length === 0 && pendingReads > 0 && <div className="card api-error-banner api-loading-banner" role="status" aria-live="polite"><span>Loading your saved information…</span></div>}
          {apiFailures.length > 0 && <section className="card api-error-banner" role="status" aria-live="polite">
            <div>
              <strong>Some saved information could not be loaded.</strong>
              <p>{apiFailures[0].message} Affected sections may look empty until you reload and retry.</p>
            </div>
            <button className="btn btn-secondary sm" onClick={() => window.location.reload()}>Reload to retry</button>
          </section>}
          <ErrorBoundary key={location.pathname}><Outlet /></ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
