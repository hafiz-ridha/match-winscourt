import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './styles.css';
import { Loader, ToastProvider } from './components/ui.tsx';
import { initLayout } from './layout.ts';
import { startUpdateCheck } from './update.ts';
import { Home } from './pages/Home.tsx';
import { CreateSession } from './pages/CreateSession.tsx';
import { SessionPage } from './pages/SessionPage.tsx';
import { Referee } from './pages/Referee.tsx';
import { LocalReferee } from './pages/LocalReferee.tsx';
import { TvBoard } from './pages/TvBoard.tsx';
import { Join } from './pages/Join.tsx';
import { Admin } from './pages/Admin.tsx';
import { DisplayPair } from './pages/DisplayPair.tsx';
// AI Match Analysis dimuat terpisah (berat) hanya saat dibuka.
const Analysis = lazy(() => import('./pages/Analysis.tsx').then((m) => ({ default: m.Analysis })));

// Aplikasi berhasil dimuat: reset penanda muat-ulang dan rapikan ?_r= dari URL (lihat index.html).
try {
  sessionStorage.removeItem('mwc.reloaded');
} catch {
  /* mode privat */
}
if (location.search.includes('_r=')) {
  const u = new URL(location.href);
  u.searchParams.delete('_r');
  history.replaceState(null, '', u.pathname + u.search + u.hash);
}

// Mode tampilan (HP / desktop) sebelum halaman pertama digambar.
initLayout();
// Versi baru setelah deploy → muat ulang (halaman lama di HP tidak tertinggal).
startUpdateCheck();

function NotFound() {
  return (
    <div className="app">
      <div className="card stack center" style={{ marginTop: 40 }}>
        <h2>Halaman tidak ditemukan</h2>
        <a className="btn btn-primary" href="/">
          Ke beranda
        </a>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/baru/:bookingId" element={<CreateSession />} />
          <Route path="/s/:slug" element={<SessionPage />} />
          <Route path="/s/:slug/wasit" element={<Referee />} />
          <Route path="/s/:slug/tv" element={<TvBoard />} />
          <Route path="/s/:slug/gabung" element={<Join />} />
          <Route path="/wasit-lokal" element={<LocalReferee />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/layar" element={<DisplayPair />} />
          <Route
            path="/analisis"
            element={
              <Suspense fallback={<Loader text="Memuat analisis…" />}>
                <Analysis />
              </Suspense>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  </StrictMode>,
);
