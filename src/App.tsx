import React, { useEffect, useState } from 'react';
import { ToastProvider } from './components/Toast';
import { LoginPage } from './pages/LoginPage';
import { GuestMenuPage } from './pages/GuestMenuPage';
import { FeedbackPage } from './pages/FeedbackPage';
import { CaptainDashboard } from './pages/captain/CaptainDashboard';
import { KitchenDashboard } from './pages/kitchen/KitchenDashboard';
import { PickupDashboard } from './pages/pickup/PickupDashboard';
import { StewardDashboard } from './pages/steward/StewardDashboard';
import { ManagerDashboard } from './pages/manager/ManagerDashboard';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { api, getStoredToken, setStoredToken } from './lib/api';
import { UserProfile } from './lib/types';

function AppRouter() {
  const path = window.location.pathname;
  const [user, setUser] = useState<UserProfile | null>(null);
  const [checking, setChecking] = useState(true);

  const isPublicMenu = path.startsWith('/menu');
  const isFeedback = path.startsWith('/feedback/');

  useEffect(() => {
    if (isPublicMenu || isFeedback) {
      setChecking(false);
      return;
    }
    const token = getStoredToken();
    if (!token) {
      setChecking(false);
      return;
    }
    api<{ user: UserProfile }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setChecking(false));
  }, [isPublicMenu, isFeedback]);

  if (isPublicMenu) {
    const qrToken = path.replace(/^\/menu\/?/, '').split('/')[0] || 'browse';
    return <GuestMenuPage qrToken={decodeURIComponent(qrToken)} />;
  }

  if (isFeedback) {
    const fbToken = path.replace(/^\/feedback\//, '').split('/')[0];
    return <FeedbackPage token={decodeURIComponent(fbToken)} />;
  }

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F5F2] text-sm font-semibold text-slate-500">
        Loading Saffron &amp; Slate...
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={(u) => setUser(u)} />;
  }

  const handleLogout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
  };

  switch (user.role) {
    case 'admin':
      return <AdminDashboard user={user} onLogout={handleLogout} />;
    case 'manager':
      return <ManagerDashboard user={user} onLogout={handleLogout} />;
    case 'captain':
      return <CaptainDashboard user={user} onLogout={handleLogout} />;
    case 'kitchen':
      return <KitchenDashboard user={user} onLogout={handleLogout} />;
    case 'pickup':
      return <PickupDashboard user={user} onLogout={handleLogout} />;
    case 'steward':
      return <StewardDashboard user={user} onLogout={handleLogout} />;
    default:
      return <LoginPage onLogin={(u) => setUser(u)} />;
  }
}

export default function App() {
  return (
    <ToastProvider>
      <AppRouter />
    </ToastProvider>
  );
}
