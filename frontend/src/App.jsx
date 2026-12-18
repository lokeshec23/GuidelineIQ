import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import MainLayout from "./components/Layout/MainLayout";
import { PromptProvider } from "./context/PromptContext";
import { App as AntApp, ConfigProvider, theme as antdTheme } from "antd";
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
const GuidelineRegistryDetailPage = lazy(() => import("./pages/Rules/GuidelineRegistryDetailPage"));
const LoanTapeRunDetailPage = lazy(() => import("./pages/Rules/LoanTapeRunDetailPage"));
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
        <Route path="/rules/registry/:encryptedId" element={<GuidelineRegistryDetailPage />} />
        <Route path="/rules/runs/:encryptedId" element={<LoanTapeRunDetailPage />} />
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
              colorPrimaryHover: "#38b6f2",
              colorPrimaryActive: "#1a729d",
              colorLink: "#38b6f2",
              colorLinkHover: "#60c6f7",
              borderRadius: 6,
              fontFamily: '"Creato Display", sans-serif',
              colorBgBase: "#0b0f14",
              colorBgContainer: "#111720",
              colorBgElevated: "#17202c",
              colorBgLayout: "#0b0f14",
              colorBgSpotlight: "#1e2938",
              colorFillSecondary: "#1b2533",
              colorFillTertiary: "#151d28",
              colorBorder: "#233042",
              colorBorderSecondary: "#1c2635",
              colorText: "#f1f5f9",
              colorTextSecondary: "#cbd5e1",
              colorTextTertiary: "#8b9bb0",
              colorTextPlaceholder: "#64748b",
              controlItemBgHover: "#1b2635",
              controlItemBgActive: "rgba(36, 161, 221, 0.16)",
            }
          : {
              colorPrimary: "#24a1dd",
              colorLink: "#24a1dd",
              colorLinkHover: "#1a729d",
              borderRadius: 6,
              fontFamily: '"Creato Display", sans-serif',
              colorBorder: "#e0e0e0",
              colorText: "#141414",
            },
        components: {
          Table: isDark
            ? {
                headerBg: "#133e59",
                headerColor: "#f8fafc",
                headerSortActiveBg: "#174b6b",
                headerSortHoverBg: "#164664",
                fixedHeaderSortActiveBg: "#174b6b",
                borderColor: "#233042",
                rowHoverBg: "#132635",
                rowSelectedBg: "#152b3b",
                rowSelectedHoverBg: "#183347",
                colorBgContainer: "#111720",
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
            itemActiveBg: isDark ? "#17202c" : "#ffffff",
            colorPrimary: "#24a1dd",
          },
          Modal: isDark
            ? {
                contentBg: "#111720",
                headerBg: "#111720",
                footerBg: "#111720",
              }
            : {
                contentBg: "#ffffff",
                headerBg: "#ffffff",
              },
          Drawer: isDark
            ? {
                colorBgElevated: "#111720",
              }
            : {},
          Select: isDark
            ? {
                selectorBg: "#17202c",
                optionSelectedBg: "rgba(36, 161, 221, 0.18)",
                optionActiveBg: "#1b2635",
              }
            : {},
          Input: isDark
            ? {
                colorBgContainer: "#17202c",
                activeBg: "#17202c",
                hoverBg: "#17202c",
              }
            : {},
          DatePicker: isDark
            ? {
                colorBgContainer: "#17202c",
                colorBgElevated: "#17202c",
                cellHoverBg: "#1b2635",
              }
            : {},
          Segmented: isDark
            ? {
                trackBg: "#151d28",
                itemSelectedBg: "#24a1dd",
                itemSelectedColor: "#ffffff",
                itemColor: "#cbd5e1",
                itemHoverColor: "#f1f5f9",
                itemHoverBg: "#1b2635",
              }
            : {},
          Tabs: isDark
            ? {
                itemColor: "#8b9bb0",
                itemHoverColor: "#f1f5f9",
                itemSelectedColor: "#38b6f2",
                inkBarColor: "#24a1dd",
              }
            : {},
          Tooltip: isDark
            ? {
                colorBgSpotlight: "#1e2938",
                colorTextLightSolid: "#f1f5f9",
              }
            : {},
          Button: isDark
            ? {
                defaultBg: "#17202c",
                defaultBorderColor: "#233042",
                defaultColor: "#f1f5f9",
              }
            : {},
        },
      }}
    >
      <AntApp>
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
                    background: isDark ? '#17202c' : '#1e293b',
                    color: '#f1f5f9',
                    border: isDark ? '1px solid #233042' : 'none',
                    boxShadow: isDark ? '0 12px 28px rgba(0, 0, 0, 0.55)' : '0 8px 20px rgba(0, 0, 0, 0.16)',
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
      </AntApp>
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
