import React, { useState } from "react";
import { Dropdown, Avatar, Tooltip } from "antd";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { useNavigate, useLocation } from "react-router-dom";
import { prefetchTabData } from "../../utils/tabDataCache";
import UserSettingsDrawer from "../Settings/UserSettingsDrawer";
import {
  LayoutDashboard,
  FileSearch,
  GitCompare,
  SlidersHorizontal,
  Users,
  PanelLeftOpen,
  PanelLeftClose,
  LogOut,
  Settings,
  User,
  Sun,
  Moon,
  Monitor,
  ChevronDown,
  ChevronRight,
  Check,
  Shield,
  Palette,
} from "../common/LucideIcons";
import "./MainLayout.css";

const ROUTE_PRELOADERS = {
  "/dashboard": () => import("../../pages/Dashboard/DashboardPage"),
  "/ingest": () => import("../../pages/Ingest/IngestPage"),
  "/compare": () => import("../../pages/Compare/ComparePage"),
  "/rules": () => import("../../pages/Rules/GuidelineRulesPage"),
  "/config-parameters": () => import("../../pages/Settings/ConfigParametersPage"),
  "/management": () => import("../../pages/Management/ManagementPage"),
};

const ROUTE_ORDER = {
  "/dashboard": 0,
  "/ingest": 1,
  "/compare": 2,
  "/rules": 3,
  "/config-parameters": 4,
  "/management": 5,
  "/prompts": 6,
  "/ingestion-prompt": 7,
  "/comparison-prompt": 8,
  "/settings": 9,
  "/account-settings": 10,
};

const getRouteOrder = (pathname) => {
  if (pathname in ROUTE_ORDER) return ROUTE_ORDER[pathname];
  const matched = Object.keys(ROUTE_ORDER).find((key) =>
    pathname.startsWith(`${key}/`)
  );
  return matched ? ROUTE_ORDER[matched] : -1;
};

const MainLayout = ({ children }) => {
  const { user, logout, isAdmin } = useAuth();
  const { themeMode, setThemeMode } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const mainContentRef = React.useRef(null);
  const [collapsed, setCollapsed] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [appearanceExpanded, setAppearanceExpanded] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsModalTab, setSettingsModalTab] = useState("profile");
  const [routeTransition, setRouteTransition] = useState({
    pathname: location.pathname,
    direction: "none",
    transitionKey: 0,
    animating: false,
  });

  if (location.pathname !== routeTransition.pathname) {
    const prevOrder = getRouteOrder(routeTransition.pathname);
    const nextOrder = getRouteOrder(location.pathname);
    let nextDirection = "fade";
    if (prevOrder !== -1 && nextOrder !== -1 && prevOrder !== nextOrder) {
      nextDirection = nextOrder > prevOrder ? "right" : "left";
    } else if (nextOrder !== -1 && prevOrder === -1) {
      nextDirection = "left";
    }
    setRouteTransition({
      pathname: location.pathname,
      direction: nextDirection,
      transitionKey: routeTransition.transitionKey + 1,
      animating: true,
    });
  }

  const navigateSmoothly = React.useCallback(
    (targetPath) => {
      if (location.pathname === targetPath) return;
      React.startTransition(() => {
        navigate(targetPath);
      });
    },
    [location.pathname, navigate]
  );

  const handlePrefetchRoute = React.useCallback(
    (routeKey) => {
      const preload = ROUTE_PRELOADERS[routeKey];
      if (preload) {
        preload().catch(() => { });
      }
      prefetchTabData(routeKey, user);
    },
    [user]
  );

  React.useEffect(() => {
    if (mainContentRef.current) {
      mainContentRef.current.scrollTop = 0;
    }
  }, [location.pathname]);

  const pageTitles = {
    "/dashboard": { title: "", subtitle: "" }, // Rendered inside DashboardPage (Ratelock style)
    "/ingest": { title: "", subtitle: "" }, // Rendered inside IngestPage (Ratelock style)
    "/compare": { title: "", subtitle: "" }, // Rendered inside ComparePage (Ratelock style)
    "/rules": { title: "", subtitle: "" },
    "/prompts": {
      title: "Prompts",
      subtitle: "Manage system and user prompts",
    },
    "/ingestion-prompt": {
      title: "Ingestion Prompt",
      subtitle: "Configure extraction instructions",
    },
    "/comparison-prompt": {
      title: "Comparison Prompt",
      subtitle: "Configure comparison instructions",
    },
    "/management": { title: "", subtitle: "" }, // Rendered inside ManagementPage (Ratelock style)
    "/config-parameters": { title: "", subtitle: "" }, // Rendered inside ConfigParametersPage (Ratelock style)
    "/settings": {
      title: "Settings",
      subtitle: "General application configuration",
    },
    "/account-settings": { title: "", subtitle: "" },
  };

  const currentPage = pageTitles[location.pathname] || { title: "", subtitle: "" };

  React.useEffect(() => {
    const checkMobile = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
      if (!mobile) {
        setMobileDrawerOpen(false);
      }
    };

    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  const handleLogout = React.useCallback(() => {
    setUserMenuOpen(false);
    logout();
    navigate("/login");
  }, [logout, navigate]);

  const openSettingsModal = React.useCallback((tab = "profile") => {
    setUserMenuOpen(false);
    setSettingsModalTab(tab);
    setSettingsModalOpen(true);
  }, []);

  const displayName = user?.displayName || user?.username || "User";
  const userInitial =
    (displayName || user?.email || "U")[0]?.toUpperCase() || "U";

  const activeThemeIcon =
    themeMode === "dark" ? (
      <Moon size={14} />
    ) : themeMode === "light" ? (
      <Sun size={14} />
    ) : (
      <Monitor size={14} />
    );

  const userProfileCard = React.useMemo(
    () => (
      <div className="ld-user-popover w-[300px] rounded-2xl shadow-xl overflow-hidden border border-[var(--ld-gray-border)] bg-[var(--ld-surface)] mt-2">
        {/* Chrome-style Top Profile Section */}
        <div className="relative pt-4 pb-3.5 px-4 flex flex-col items-center text-center border-b border-[var(--ld-gray-border)] bg-[var(--ld-surface-elevated)]">
          {user?.email && (
            <div className="text-[11px] font-medium text-[var(--ld-gray-muted)] mb-3 truncate max-w-full">
              {user.email}
            </div>
          )}

          <div className="p-0.5 rounded-full bg-[var(--ld-surface)] shadow-sm mb-2.5">
            <Avatar
              size={58}
              src={user?.avatarUrl}
              style={{
                background:
                  "linear-gradient(120deg, #24a1dd 0.68%, #1a729d 99.94%)",
                color: "#ffffff",
                fontSize: "22px",
                fontWeight: 700,
              }}
            >
              {userInitial}
            </Avatar>
          </div>

          <h3 className="ld-font-jura font-bold text-[16px] text-[var(--ld-gray-dark)] m-0 leading-tight">
            Hi, {displayName}!
          </h3>

          <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ld-gray-muted)] mt-1">
            <Shield size={11} className="text-[#24a1dd]" />
            <span>{isAdmin ? "Admin Account" : "User Account"}</span>
          </div>
        </div>

        {/* Chrome-style Accordion & Menu Actions */}
        <div className="p-1.5 space-y-0.5">
          {/* Appearance Accordion */}
          <div className="rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setAppearanceExpanded((prev) => !prev)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl border-0 bg-transparent text-[13px] font-medium text-[var(--ld-gray-dark)] hover:bg-[var(--ld-gray-bg)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <span className="text-[var(--ld-gray-muted)] flex items-center">
                  <Palette size={15} />
                </span>
                <span>Appearance</span>
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-[var(--ld-gray-muted)] capitalize">
                {activeThemeIcon}
                <span>{themeMode}</span>
                <ChevronDown
                  size={14}
                  className={`transition-transform duration-200 ${
                    appearanceExpanded ? "rotate-180" : ""
                  }`}
                />
              </span>
            </button>

            {appearanceExpanded && (
              <div className="mx-2 mb-1.5 mt-0.5 p-1 rounded-xl bg-[var(--ld-gray-bg)] border border-[var(--ld-gray-border)] space-y-0.5">
                {[
                  { id: "light", label: "Light", icon: Sun },
                  { id: "dark", label: "Dark", icon: Moon },
                  { id: "system", label: "System", icon: Monitor },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = themeMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setThemeMode(opt.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border-0 text-[12px] cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--ld-primary-subtle)] text-[var(--ld-primary)] font-semibold"
                          : "bg-transparent text-[var(--ld-gray)] hover:bg-[var(--ld-surface)]"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Icon size={13} />
                        <span>{opt.label}</span>
                      </span>
                      {active && <Check size={13} />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Profile Item */}
          <button
            type="button"
            onClick={() => openSettingsModal("profile")}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl border-0 bg-transparent text-[13px] font-medium text-[var(--ld-gray-dark)] hover:bg-[var(--ld-gray-bg)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <span className="text-[var(--ld-gray-muted)] flex items-center">
                <User size={15} />
              </span>
              <span>Profile</span>
            </span>
            <ChevronRight size={14} className="text-[var(--ld-gray-muted)]" />
          </button>

          {/* Settings Item */}
          <button
            type="button"
            onClick={() => openSettingsModal("appearance")}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl border-0 bg-transparent text-[13px] font-medium text-[var(--ld-gray-dark)] hover:bg-[var(--ld-gray-bg)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <span className="text-[var(--ld-gray-muted)] flex items-center">
                <Settings size={15} />
              </span>
              <span>Settings</span>
            </span>
            <ChevronRight size={14} className="text-[var(--ld-gray-muted)]" />
          </button>
        </div>

        {/* Sign Out */}
        <div className="p-1.5 border-t border-[var(--ld-gray-border)]">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border-0 bg-transparent text-[13px] font-medium text-[var(--ld-red)] hover:bg-red-500/10 transition-colors cursor-pointer"
          >
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    ),
    [
      user,
      displayName,
      userInitial,
      isAdmin,
      themeMode,
      activeThemeIcon,
      appearanceExpanded,
      setThemeMode,
      openSettingsModal,
      handleLogout,
    ]
  );

  const navItems = React.useMemo(() => {
    const baseItems = [
      {
        key: "/dashboard",
        icon: <LayoutDashboard size={16} />,
        label: "Dashboard",
      },
      {
        key: "/ingest",
        icon: <FileSearch size={16} />,
        label: "Ingest Guidelines",
      },
      {
        key: "/compare",
        icon: <GitCompare size={16} />,
        label: "Compare Guidelines",
      },
      {
        key: "/rules",
        icon: <Shield size={16} />,
        label: "Guideline Rules",
      },
      {
        key: "/config-parameters",
        icon: <SlidersHorizontal size={16} />,
        label: "Config Parameters",
        adminOnly: true,
      },
      {
        key: "/management",
        icon: <Users size={16} />,
        label: "Management",
        adminOnly: true,
      },
    ];

    return baseItems.filter((item) => !item.adminOnly || isAdmin);
  }, [isAdmin]);

  const sidebarWidth = collapsed ? 54 : 210;

  return (
    <div className="h-screen w-screen overflow-hidden bg-[var(--ld-body-bg)]">
      {/* TOP HEADER (Ratelock .ld-top-nav) */}
      <header className="ld-top-nav">
        <div className="flex items-center gap-3">
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(!mobileDrawerOpen)}
              className="p-1.5 rounded-md text-[#1a729d] hover:bg-[#f3f4f6] border-0 bg-transparent cursor-pointer flex items-center justify-center"
              aria-label="Toggle navigation"
            >
              <PanelLeftOpen size={18} />
            </button>
          )}
          <div
            className="cursor-pointer flex items-center gap-2.5"
            onClick={() => navigateSmoothly("/dashboard")}
          >
            <img
              src="/loandna_logo.png"
              alt="LoanDNA Logo"
              className="h-7 sm:h-8 w-auto object-contain object-left"
            />
            <span className="hidden sm:inline-block h-5 w-[1px] bg-[var(--ld-gray-border)]" />
            <span className="hidden sm:inline-flex items-center gap-1.5 ld-font-jura text-[15px] sm:text-[16px] font-semibold tracking-wide text-[#24a1dd]">
              Guideline IQ
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* <Tooltip title="Notifications">
            <button
              type="button"
              className="ld-bell-btn"
              onClick={() => navigateSmoothly("/dashboard")}
              aria-label="Notifications"
            >
              <BellRing size={18} />
            </button>
          </Tooltip> */}

          <Dropdown
            open={userMenuOpen}
            onOpenChange={(nextOpen) => {
              setUserMenuOpen(nextOpen);
              if (!nextOpen) setAppearanceExpanded(false);
            }}
            popupRender={() => userProfileCard}
            placement="bottomRight"
            trigger={["click"]}
          >
            <button
              type="button"
              className="ld-avatar-trigger"
              title={displayName || "Profile"}
            >
              {userInitial}
            </button>
          </Dropdown>
        </div>
      </header>

      {/* LEFT SIDEBAR (Ratelock .ld-side-nav) */}
      <nav
        className="ld-side-nav"
        style={{
          width: isMobile ? 210 : sidebarWidth,
          left: isMobile ? (mobileDrawerOpen ? 0 : -220) : 0,
        }}
      >
        {/* Collapse Toggle Row */}
        <div
          className={`flex items-center h-10 px-3 mt-1 ${collapsed && !isMobile ? "justify-center" : "justify-between"
            }`}
        >
          {(!collapsed || isMobile) && (
            <span className="text-[11px] font-medium uppercase tracking-wider text-[rgba(48,48,48,0.65)]">
              Collapse
            </span>
          )}
          <button
            type="button"
            onClick={() =>
              isMobile ? setMobileDrawerOpen(false) : setCollapsed(!collapsed)
            }
            className="p-1.5 rounded-md border-0 bg-transparent text-[#1a729d] hover:bg-white/80 cursor-pointer flex items-center justify-center transition-colors"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed && !isMobile ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </button>
        </div>

        {/* Navigation Items */}
        <div className="ld-side-menu-list">
          {navItems.map((item) => {
            const isActive =
              location.pathname === item.key ||
              location.pathname.startsWith(`${item.key}/`);
            const button = (
              <button
                key={item.key}
                type="button"
                onMouseEnter={() => handlePrefetchRoute(item.key)}
                onFocus={() => handlePrefetchRoute(item.key)}
                onClick={() => {
                  navigateSmoothly(item.key);
                  if (isMobile) setMobileDrawerOpen(false);
                }}
                className={`ld-side-menu-btn ${collapsed && !isMobile ? "ld-side-menu-btn--collapsed" : ""
                  } ${isActive ? "ld-side-menu-btn--selected" : ""}`}
              >
                <span className="ld-side-menu-icon">{item.icon}</span>
                {(!collapsed || isMobile) && (
                  <span className="truncate">{item.label}</span>
                )}
              </button>
            );

            return collapsed && !isMobile ? (
              <Tooltip key={item.key} title={item.label} placement="right">
                {button}
              </Tooltip>
            ) : (
              button
            );
          })}
        </div>
      </nav>

      {/* Mobile Overlay */}
      {isMobile && mobileDrawerOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-10"
          style={{ top: "60px" }}
          onClick={() => setMobileDrawerOpen(false)}
        />
      )}

      {/* MAIN CONTENT (Ratelock .ld-app-shell-content) */}
      <main
        ref={mainContentRef}
        className="ld-app-shell-content"
        style={{
          marginLeft: isMobile ? 0 : sidebarWidth,
          width: isMobile ? "100vw" : `calc(100vw - ${sidebarWidth}px)`,
        }}
      >
        <div
          key={routeTransition.transitionKey}
          className={`ld-page-transition ${routeTransition.animating && routeTransition.direction !== "none"
            ? `ld-page-transition--${routeTransition.direction}`
            : ""
            }`}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) {
              setRouteTransition((prev) =>
                prev.animating ? { ...prev, animating: false } : prev
              );
            }
          }}
        >
          {currentPage.title && (
            <div className="mb-5">
              <h2 className="ld-font-jura text-[24px] font-bold leading-[32px] text-[var(--ld-gray-dark)] m-0">
                {currentPage.title}
              </h2>
              {currentPage.subtitle && (
                <p className="text-[12px] text-[var(--ld-gray-muted)] mt-0.5 mb-0">
                  {currentPage.subtitle}
                </p>
              )}
            </div>
          )}
          {children}
        </div>
      </main>

      <UserSettingsDrawer
        open={settingsModalOpen}
        initialTab={settingsModalTab}
        onClose={() => setSettingsModalOpen(false)}
      />
    </div>
  );
};

export default MainLayout;
