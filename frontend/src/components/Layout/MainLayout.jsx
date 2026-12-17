import React, { useState } from "react";
import { Dropdown, Avatar, Button, Tooltip } from "antd";
import { useAuth } from "../../context/AuthContext";
import { useNavigate, useLocation } from "react-router-dom";
import { prefetchTabData } from "../../utils/tabDataCache";
import {
  LayoutDashboard,
  FileSearch,
  GitCompare,
  SlidersHorizontal,
  Users,
  PanelLeftOpen,
  PanelLeftClose,
  BellRing,
  LogOut,
  Lock,
} from "../common/LucideIcons";
import "./MainLayout.css";

const ROUTE_PRELOADERS = {
  "/dashboard": () => import("../../pages/Dashboard/DashboardPage"),
  "/ingest": () => import("../../pages/Ingest/IngestPage"),
  "/compare": () => import("../../pages/Compare/ComparePage"),
  "/config-parameters": () => import("../../pages/Settings/ConfigParametersPage"),
  "/management": () => import("../../pages/Management/ManagementPage"),
};

const ROUTE_ORDER = {
  "/dashboard": 0,
  "/ingest": 1,
  "/compare": 2,
  "/config-parameters": 3,
  "/management": 4,
  "/prompts": 5,
  "/ingestion-prompt": 6,
  "/comparison-prompt": 7,
  "/settings": 8,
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
  const navigate = useNavigate();
  const location = useLocation();
  const mainContentRef = React.useRef(null);
  const [collapsed, setCollapsed] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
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
    logout();
    navigate("/login");
  }, [logout, navigate]);

  const userInitial = user?.username?.[0]?.toUpperCase() || "U";

  const userProfileCard = React.useMemo(
    () => (
      <div className="bg-white rounded-xl shadow-lg w-64 overflow-hidden border border-[#e0e0e0] mt-2">
        <div
          className="h-16 relative overflow-hidden"
          style={{
            background: "linear-gradient(120deg, #e9f6fc 0%, #d4eefb 100%)",
          }}
        >
          <div className="absolute -top-2 -right-2 w-14 h-14 bg-[#24a1dd]/15 rounded-full" />
          <div className="absolute top-3 right-8 w-4 h-4 bg-[#1a729d]/15 rounded-full" />
        </div>
        <div className="px-5 pb-4">
          <div className="relative -mt-8 mb-2.5 flex justify-center">
            <div className="p-0.5 bg-white rounded-full shadow-sm">
              <Avatar
                size={56}
                src={user?.avatarUrl}
                style={{
                  background: "linear-gradient(120deg, #24a1dd 0.68%, #1a729d 99.94%)",
                  color: "#ffffff",
                  fontSize: "22px",
                  fontWeight: 600,
                }}
              >
                {userInitial}
              </Avatar>
            </div>
          </div>
          <div className="text-center mb-4">
            <h3 className="ld-font-jura font-bold text-base text-[#141414] m-0">
              {user?.username || "User"}
            </h3>
            <div className="flex items-center justify-center gap-1.5 text-xs text-[rgba(48,48,48,0.85)] mt-1">
              <Lock size={12} />
              <span>{isAdmin ? "Admin" : "User"}</span>
            </div>
          </div>
          <div className="pt-2 border-t border-[#e0e0e0]">
            <Button
              type="text"
              danger
              onClick={handleLogout}
              className="w-full flex items-center justify-start gap-2 px-2 hover:bg-red-50 font-medium"
            >
              <LogOut size={14} />
              <span>Logout</span>
            </Button>
          </div>
        </div>
      </div>
    ),
    [user, userInitial, isAdmin, handleLogout]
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
    <div className="h-screen w-screen overflow-hidden bg-white">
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
            <span className="hidden sm:inline-block h-5 w-[1px] bg-[#e0e0e0]" />
            <span className="hidden sm:inline-flex items-center gap-1.5 ld-font-jura text-[15px] sm:text-[16px] font-semibold tracking-wide text-[#1a729d]">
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
            popupRender={() => userProfileCard}
            placement="bottomRight"
            trigger={["click"]}
          >
            <button
              type="button"
              className="ld-avatar-trigger"
              title={user?.username || "Profile"}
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
              <h2 className="ld-font-jura text-[24px] font-bold leading-[32px] text-[#141414] m-0">
                {currentPage.title}
              </h2>
              {currentPage.subtitle && (
                <p className="text-[12px] text-[rgba(48,48,48,0.75)] mt-0.5 mb-0">
                  {currentPage.subtitle}
                </p>
              )}
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
};

export default MainLayout;
