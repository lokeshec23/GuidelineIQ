import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import MainLayout from "./components/Layout/MainLayout";
import { PromptProvider } from "./context/PromptContext";
import { ConfigProvider, theme as antdTheme } from "antd";
import { Toaster } from 'react-hot-toast';
import LoadingFallback from "./components/common/LoadingFallback";

// Lazy load page components
const LoginPage = lazy(() => import("./pages/Auth/LoginPage"));
const RegisterPage = lazy(() => import("./pages/Auth/RegisterPage"));
const ForgotPasswordPage = lazy(() => import("./pages/Auth/ForgotPasswordPage"));
const DashboardPage = lazy(() => import("./pages/Dashboard/DashboardPage"));
const DashboardPreviewPage = lazy(() => import("./pages/Dashboard/DashboardPreviewPage"));
const IngestPage = lazy(() => import("./pages/Ingest/IngestPage"));
const ComparePage = lazy(() => import("./pages/Compare/ComparePage"));
const GuidelineRulesPage = lazy(() => import("./pages/Rules/GuidelineRulesPage"));
const SettingsPage = lazy(() => import("./pages/Settings/SettingsPage"));
const AccountSettingsPage = lazy(() => import("./pages/Settings/AccountSettingsPage"));
const PromptsPage = lazy(() => import("./pages/Prompts/PromptsPage"));
const IngestionPromptPage = lazy(() => import("./pages/Prompts/IngestionPromptPage"));
const ComparisonPromptPage = lazy(() => import("./pages/Prompts/ComparisonPromptPage"));
const ManagementPage = lazy(() => import("./pages/Management/ManagementPage"));
const ConfigParametersPage = lazy(() => import("./pages/Settings/ConfigParametersPage"));
const SSOPage = lazy(() => import("./pages/Auth/SSOPage"));

// Persistent layout for authenticated routes so MainLayout stays mounted across page transitions
const ProtectedLayout = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return <LoadingFallback />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <MainLayout>
      <Suspense fallback={<LoadingFallback embedded />}>
        <Outlet />
      </Suspense>
    </MainLayout>
  );
};

// Admin guard rendered inside ProtectedLayout
const AdminGuard = () => {
  const { isAdmin } = useAuth();

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
};

// Public Route Component (redirect if logged in)
const PublicRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return <LoadingFallback />;
  }

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

function AppRoutes() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route
        path="/login"
        element={
          <Suspense fallback={<LoadingFallback />}>
            <PublicRoute>
              <LoginPage />
            </PublicRoute>
          </Suspense>
        }
      />
      <Route
        path="/register"
        element={
          <Suspense fallback={<LoadingFallback />}>
            <PublicRoute>
              <RegisterPage />
            </PublicRoute>
          </Suspense>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <Suspense fallback={<LoadingFallback />}>
            <PublicRoute>
              <ForgotPasswordPage />
            </PublicRoute>
          </Suspense>
        }
      />
      <Route
        path="/sso"
        element={
          <Suspense fallback={<LoadingFallback />}>
            <PublicRoute>
              <SSOPage />
            </PublicRoute>
          </Suspense>
        }
      />

      {/* Protected Routes sharing persistent MainLayout */}
      <Route element={<ProtectedLayout />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/dashboard/ingest/:encryptedId" element={<DashboardPreviewPage mode="ingest" />} />
        <Route path="/dashboard/compare/:encryptedId" element={<DashboardPreviewPage mode="compare" />} />
        <Route path="/ingest" element={<IngestPage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/rules" element={<GuidelineRulesPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/account-settings" element={<AccountSettingsPage />} />
        <Route path="/prompts" element={<PromptsPage />} />
        <Route path="/ingestion-prompt" element={<IngestionPromptPage />} />
        <Route path="/comparison-prompt" element={<ComparisonPromptPage />} />

        {/* Admin Routes */}
        <Route element={<AdminGuard />}>
          <Route path="/management" element={<ManagementPage />} />
          <Route path="/config-parameters" element={<ConfigParametersPage />} />
        </Route>
      </Route>

      {/* Redirect root to dashboard */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />

      {/* 404 */}
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

function AppContent() {
  const { isDark } = useTheme();

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: isDark
          ? {
              colorPrimary: "#24a1dd",
              colorLink: "#38b6f2",
              colorLinkHover: "#24a1dd",
              borderRadius: 5,
              fontFamily: '"Creato Display", sans-serif',
              colorBgBase: "#0f1419",
              colorBgContainer: "#161d24",
              colorBgElevated: "#1e2732",
              colorBgLayout: "#0f1419",
              colorBorder: "#2a3441",
              colorBorderSecondary: "#232c37",
              colorText: "#f1f5f9",
              colorTextSecondary: "#cbd5e1",
              colorTextTertiary: "#94a3b8",
            }
          : {
              colorPrimary: "#24a1dd",
              colorLink: "#24a1dd",
              colorLinkHover: "#1a729d",
              borderRadius: 5,
              fontFamily: '"Creato Display", sans-serif',
              colorBorder: "#e0e0e0",
              colorText: "#141414",
            },
        components: {
          Table: isDark
            ? {
                headerBg: "#1a729d",
                headerColor: "#ffffff",
                headerSortActiveBg: "#166287",
                headerSortHoverBg: "#186a92",
                borderColor: "#2a3441",
                rowHoverBg: "rgba(36, 161, 221, 0.14)",
                colorBgContainer: "#161d24",
              }
            : {
                headerBg: "#1a729d",
                headerColor: "#ffffff",
                headerSortActiveBg: "#166287",
                headerSortHoverBg: "#186a92",
                borderColor: "#e0e0e0",
                rowHoverBg: "#e9f6fc",
              },
          Pagination: {
            itemActiveBg: isDark ? "#1e2732" : "#ffffff",
            colorPrimary: "#24a1dd",
          },
          Modal: {
            contentBg: isDark ? "#161d24" : "#ffffff",
            headerBg: isDark ? "#161d24" : "#ffffff",
          },
        },
      }}
    >
      <BrowserRouter>
        <AuthProvider>
          <PromptProvider>
            <AppRoutes />
            <Toaster
              position="bottom-right"
              reverseOrder={false}
              gutter={8}
              containerStyle={{
                bottom: 20,
                right: 20,
              }}
              toastOptions={{
                duration: 3000,
                style: {
                  borderRadius: '8px',
                  background: isDark ? '#1e2732' : '#333',
                  color: '#fff',
                  border: isDark ? '1px solid #2a3441' : 'none',
                  padding: '12px 16px',
                  fontSize: '14px',
                  maxWidth: '500px',
                },
                success: {
                  duration: 3000,
                  iconTheme: {
                    primary: '#10b981',
                    secondary: '#fff',
                  },
                },
                error: {
                  duration: 4000,
                  iconTheme: {
                    primary: '#ef4444',
                    secondary: '#fff',
                  },
                },
              }}
            />
          </PromptProvider>
        </AuthProvider>
      </BrowserRouter>
    </ConfigProvider>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

export default App;
