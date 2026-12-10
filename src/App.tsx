import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RequireAuth } from './components/RequireAuth';
import { LandingPage } from './pages/LandingPage';
import { RequestAccessPage } from './pages/RequestAccessPage';
import { DashboardPage } from './pages/DashboardPage';
import { ServicesPage } from './pages/ServicesPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrdersPage } from './pages/OrdersPage';
import { SmashCoinsPage } from './pages/SmashCoinsPage';
import { WalletReturnPage } from './pages/WalletReturnPage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminPage } from './pages/AdminPage';
import { PartnerPage } from './pages/PartnerPage';
import { useAuth } from './context/AuthContext';
import { HelpPage } from './pages/HelpPage';

function AdminRoute() {
  const { isAdmin } = useAuth();
  return <RequireAuth>{isAdmin ? <AdminPage /> : <Navigate to="/services" replace />}</RequireAuth>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              {/* Public landing with opening 3D MP4 preloader */}
              <Route path="/" element={<LandingPage />} />

              {/* Enrollment access request & status screen */}
              <Route path="/request-access" element={<RequestAccessPage />} />

              {/* Compact pilot help center (public + authenticated) */}
              <Route path="/help" element={<HelpPage />} />

              {/* Protected approved-student workspace routes */}
              <Route
                path="/dashboard"
                element={
                  <RequireAuth>
                    <DashboardPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/services"
                element={
                  <RequireAuth>
                    <ServicesPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/checkout"
                element={
                  <RequireAuth>
                    <CheckoutPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/checkout/return"
                element={
                  <RequireAuth>
                    <WalletReturnPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/payments/cashfree/return"
                element={
                  <RequireAuth>
                    <WalletReturnPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/checkout/:serviceId"
                element={
                  <RequireAuth>
                    <CheckoutPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/orders"
                element={
                  <RequireAuth>
                    <OrdersPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/orders/:orderId"
                element={
                  <RequireAuth>
                    <OrdersPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/wallet"
                element={
                  <RequireAuth>
                    <SmashCoinsPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/wallet/return"
                element={
                  <RequireAuth>
                    <WalletReturnPage />
                  </RequireAuth>
                }
              />
              <Route
                path="/settings"
                element={
                  <RequireAuth>
                    <SettingsPage />
                  </RequireAuth>
                }
              />
              <Route path="/partner" element={<RequireAuth><PartnerPage /></RequireAuth>} />
              <Route path="/admin" element={<AdminRoute />} />

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
