import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { useApp } from './state/AppContext';
import { AppLayout } from './components/Shell';
import type { Permission } from './lib/types';
import { Link } from 'react-router-dom';
import { validate, whenOnline } from './lib/online';

/**
 * Page modules come from the network, so a load can fail while the connection
 * is down or after a new release replaced the file. Wait for authorization and
 * retry; if the file is gone, reload to pick up the current release. A page that
 * only just loaded is already current, so it reports the error instead of looping.
 */
function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  return lazy(() => load().catch(async () => {
    await validate();
    await whenOnline();
    return load().catch((err: unknown) => {
      if (performance.now() < 15_000) throw err;
      window.location.reload();
      return new Promise<never>(() => undefined);
    });
  }));
}

const Setup = lazyPage(() => import('./pages/Setup'));
const Login = lazyPage(() => import('./pages/Login'));
const Dashboard = lazyPage(() => import('./pages/Dashboard'));
const POS = lazyPage(() => import('./pages/POS'));
const JobCards = lazyPage(() => import('./pages/JobCards'));
const Invoices = lazyPage(() => import('./pages/Invoices'));
const Shifts = lazyPage(() => import('./pages/Shifts'));
const Customers = lazyPage(() => import('./pages/Customers'));
const Vehicles = lazyPage(() => import('./pages/Vehicles'));
const Inventory = lazyPage(() => import('./pages/Inventory'));
const Parts = lazyPage(() => import('./pages/Parts'));
const Services = lazyPage(() => import('./pages/Services'));
const LaborPage = lazyPage(() => import('./pages/Labor'));
const Purchases = lazyPage(() => import('./pages/Purchases'));
const Suppliers = lazyPage(() => import('./pages/Suppliers'));
const Returns = lazyPage(() => import('./pages/Returns'));
const WarrantyPage = lazyPage(() => import('./pages/Warranty'));
const Expenses = lazyPage(() => import('./pages/Expenses'));
const Staff = lazyPage(() => import('./pages/Staff'));
const Reports = lazyPage(() => import('./pages/Reports'));
const Analytics = lazyPage(() => import('./pages/Analytics'));
const UsersPage = lazyPage(() => import('./pages/Users'));
const SettingsPage = lazyPage(() => import('./pages/Settings'));
const Help = lazyPage(() => import('./pages/Help'));
const Privacy = lazyPage(() => import('./pages/Privacy'));

function Fallback() {
  return (
    <div className="loading-row" style={{ minHeight: '60vh' }}>
      <span className="spinner" /> Loading module…
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, settings } = useApp();
  const location = useLocation();
  if (!settings.setupComplete) return <Navigate to="/setup" replace />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <>{children}</>;
}

function Protected({ perm, children }: { perm: Permission; children: ReactNode }) {
  const { can } = useApp();
  if (!can(perm)) {
    return (
      <div className="page narrow">
        <div className="card" style={{ padding: 40, textAlign: 'center' }}>
          <div className="empty">
            <div className="icon-wrap" style={{ color: 'var(--danger)', background: 'var(--danger-bg)' }}><ShieldAlert size={22} /></div>
            <h4>You don’t have access to this module</h4>
            <p>Your role does not include the “{perm}” permission. Ask an administrator to update your role in Users &amp; Roles.</p>
            <Link className="btn btn-secondary btn-sm" to="/" style={{ marginTop: 8 }}><ArrowLeft size={13} /> Back to dashboard</Link>
          </div>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  const { user, settings } = useApp();

  return (
    <Suspense fallback={<Fallback />}>
      <Routes>
        <Route
          path="/setup"
          element={
            settings.setupComplete ? <Navigate to={user ? '/' : '/login'} replace /> : <Setup />
          }
        />
        <Route
          path="/login"
          element={
            !settings.setupComplete ? <Navigate to="/setup" replace /> : user ? <Navigate to="/" replace /> : <Login />
          }
        />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/help" element={<Help />} />
        <Route
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route index element={<Protected perm="dashboard.view"><Dashboard /></Protected>} />
          <Route path="pos" element={<Protected perm="pos.sell"><POS /></Protected>} />
          <Route path="jobcards" element={<Protected perm="jobcards.view"><JobCards /></Protected>} />
          <Route path="invoices" element={<Protected perm="invoices.view"><Invoices /></Protected>} />
          <Route path="shifts" element={<Protected perm="shifts.view"><Shifts /></Protected>} />
          <Route path="customers" element={<Protected perm="customers.view"><Customers /></Protected>} />
          <Route path="vehicles" element={<Protected perm="vehicles.view"><Vehicles /></Protected>} />
          <Route path="inventory" element={<Protected perm="inventory.view"><Inventory /></Protected>} />
          <Route path="parts" element={<Protected perm="inventory.view"><Parts /></Protected>} />
          <Route path="services" element={<Protected perm="inventory.view"><Services /></Protected>} />
          <Route path="labor" element={<Protected perm="inventory.view"><LaborPage /></Protected>} />
          <Route path="purchases" element={<Protected perm="purchases.view"><Purchases /></Protected>} />
          <Route path="suppliers" element={<Protected perm="suppliers.view"><Suppliers /></Protected>} />
          <Route path="returns" element={<Protected perm="returns.view"><Returns /></Protected>} />
          <Route path="warranty" element={<Protected perm="warranty.view"><WarrantyPage /></Protected>} />
          <Route path="expenses" element={<Protected perm="expenses.view"><Expenses /></Protected>} />
          <Route path="staff" element={<Protected perm="staff.view"><Staff /></Protected>} />
          <Route path="reports" element={<Protected perm="reports.view"><Reports /></Protected>} />
          <Route path="analytics" element={<Protected perm="analytics.view"><Analytics /></Protected>} />
          <Route path="users" element={<Protected perm="users.manage"><UsersPage /></Protected>} />
          <Route path="settings" element={<Protected perm="settings.manage"><SettingsPage /></Protected>} />
        </Route>
        <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
      </Routes>
    </Suspense>
  );
}
