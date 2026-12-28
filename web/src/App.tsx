import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Logo, ToastHost } from './components/ui';
import { AuthPage } from './pages/AuthPage';
import { BasicsPage } from './pages/BasicsPage';
import { LessonPage } from './pages/LessonPage';
import { PathPage } from './pages/PathPage';
import { PracticePage } from './pages/PracticePage';
import { ProfilePage } from './pages/ProfilePage';
import { RightsPage } from './pages/RightsPage';
import { SongPage } from './pages/SongPage';
import { TunerPage } from './pages/TunerPage';
import { bootstrap, useApp } from './store';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Splash() {
  return (
    <div className="splash">
      <Logo size={64} />
      <b>Path of Strings</b>
      <span>разогреваем струны…</span>
    </div>
  );
}

export default function App() {
  const app = useApp();
  useEffect(() => {
    void bootstrap();
  }, []);

  if (!app.booted) return <Splash />;

  return (
    <HashRouter>
      <ScrollToTop />
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<PathPage />} />
          <Route path="/song/:id" element={<SongPage />} />
          <Route path="/basics" element={<BasicsPage />} />
          <Route path="/basics/:lessonId" element={<LessonPage />} />
          <Route path="/tuner" element={<TunerPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/rights" element={<RightsPage />} />
        </Route>
        <Route path="/practice/:id" element={<PracticePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastHost />
    </HashRouter>
  );
}
