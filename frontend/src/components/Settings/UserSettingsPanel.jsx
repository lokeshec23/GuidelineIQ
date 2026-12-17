import React, { useState, useEffect } from "react";
import { Avatar, Input, Button } from "antd";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { showToast } from "../../utils/toast";
import {
  User,
  Palette,
  Sun,
  Moon,
  Monitor,
  Check,
  Shield,
  Mail,
} from "../common/LucideIcons";

const THEME_OPTIONS = [
  {
    id: "light",
    label: "Light",
    description: "Clean bright workspace with Ratelock blue accents",
    icon: Sun,
  },
  {
    id: "dark",
    label: "Dark",
    description: "Low-glare dark slate theme for extended sessions",
    icon: Moon,
  },
  {
    id: "system",
    label: "System",
    description: "Automatically matches your operating system theme",
    icon: Monitor,
  },
];

export const ProfileSettingsContent = () => {
  const { user, isAdmin, updateProfile } = useAuth();
  const [displayName, setDisplayName] = useState(
    user?.displayName || user?.username || ""
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDisplayName(user?.displayName || user?.username || "");
  }, [user]);

  const userInitial =
    (displayName || user?.username || user?.email || "U")[0]?.toUpperCase() ||
    "U";

  const handleSaveProfile = (e) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      showToast.error("Display name cannot be empty");
      return;
    }
    setSaving(true);
    try {
      updateProfile({ displayName: trimmed });
      showToast.success("Profile updated");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h3 className="ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)] m-0">
          Profile
        </h3>
        <p className="text-[12px] text-[var(--ld-gray-muted)] mt-1 mb-0">
          Manage your GuidelineIQ account identity and session details.
        </p>
      </div>

      {/* Identity Card */}
      <div className="rounded-xl border border-[var(--ld-gray-border)] overflow-hidden bg-[var(--ld-surface-elevated)]">
        <div
          className="h-14 relative"
          style={{
            background: "linear-gradient(120deg, #1a729d 0%, #24a1dd 100%)",
          }}
        >
          <div className="absolute -top-3 -right-3 w-20 h-20 rounded-full bg-white/10" />
          <div className="absolute bottom-2 right-12 w-6 h-6 rounded-full bg-white/15" />
        </div>

        <div className="px-4 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="-mt-7 p-1 rounded-full bg-[var(--ld-surface)] shadow-md shrink-0 relative z-10">
                <Avatar
                  size={52}
                  src={user?.avatarUrl}
                  style={{
                    background:
                      "linear-gradient(120deg, #24a1dd 0%, #1a729d 100%)",
                    color: "#ffffff",
                    fontSize: "20px",
                    fontWeight: 700,
                  }}
                >
                  {userInitial}
                </Avatar>
              </div>
              <div className="pt-2 min-w-0">
                <div className="text-[15px] font-bold text-[var(--ld-gray-dark)] leading-tight truncate">
                  {displayName || user?.username || "User"}
                </div>
                <div className="text-[12px] text-[var(--ld-gray-muted)] flex items-center gap-1.5 mt-0.5 truncate">
                  <Mail size={12} className="shrink-0" />
                  <span className="truncate">
                    {user?.email || "Signed-in account"}
                  </span>
                </div>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                isAdmin
                  ? "bg-[#24a1dd]/15 text-[#24a1dd] border border-[#24a1dd]/30"
                  : "bg-[var(--ld-gray-bg)] text-[var(--ld-gray)] border border-[var(--ld-gray-border)]"
              }`}
            >
              <Shield size={12} />
              {isAdmin ? "Administrator" : "Standard User"}
            </span>
          </div>
        </div>
      </div>

      {/* Editable Profile Details */}
      <form onSubmit={handleSaveProfile} className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3.5">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ld-gray-muted)] mb-1.5">
              Display Name
            </label>
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Enter display name"
              maxLength={50}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ld-gray-muted)] mb-1.5">
              Username
            </label>
            <Input value={user?.username || ""} disabled />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ld-gray-muted)] mb-1.5">
              Email Address
            </label>
            <Input value={user?.email || "Not provided"} disabled />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--ld-gray-muted)] mb-1.5">
              Access Role
            </label>
            <Input value={isAdmin ? "Admin" : "User"} disabled />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button
            type="primary"
            htmlType="submit"
            loading={saving}
            disabled={
              !displayName.trim() ||
              displayName.trim() ===
                (user?.displayName || user?.username || "")
            }
          >
            Save Profile
          </Button>
        </div>
      </form>
    </div>
  );
};

export const AppearanceSettingsContent = ({ singleColumn = false }) => {
  const { themeMode, resolvedTheme, setThemeMode } = useTheme();

  return (
    <div className="space-y-5">
      <div>
        <h3 className="ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)] m-0">
          Appearance
        </h3>
        <p className="text-[12px] text-[var(--ld-gray-muted)] mt-1 mb-0">
          Customize how GuidelineIQ looks on your device. Active theme:{" "}
          <span className="font-semibold text-[var(--ld-primary)] capitalize">
            {themeMode}
          </span>
          {themeMode === "system" && (
            <span className="text-[var(--ld-gray-muted)]">
              {" "}
              (currently {resolvedTheme})
            </span>
          )}
        </p>
      </div>

      <div
        className={`grid gap-3 ${
          singleColumn ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-3"
        }`}
      >
        {THEME_OPTIONS.map((option) => {
          const Icon = option.icon;
          const isSelected = themeMode === option.id;

          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setThemeMode(option.id)}
              className={`group relative text-left rounded-xl p-3 border transition-all cursor-pointer bg-[var(--ld-surface-elevated)] ${
                isSelected
                  ? "border-[#24a1dd] ring-2 ring-[#24a1dd]/25 shadow-sm"
                  : "border-[var(--ld-gray-border)] hover:border-[#24a1dd]/60"
              }`}
            >
              {/* Visual Mini-Preview (Chrome / Ratelock style) */}
              <div className="h-20 rounded-lg overflow-hidden border border-[var(--ld-gray-border)] mb-2.5 relative">
                {option.id === "light" && (
                  <div className="h-full w-full bg-[#ffffff] flex flex-col">
                    <div className="h-4 bg-[#ffffff] border-b border-[#e0e0e0] px-2 flex items-center justify-between">
                      <div className="w-8 h-1.5 rounded bg-[#1a729d]" />
                      <div className="w-2.5 h-2.5 rounded-full bg-[#24a1dd]" />
                    </div>
                    <div className="flex-1 flex">
                      <div className="w-5 bg-[#f3f4f6] border-r border-[#e0e0e0] p-1 space-y-1">
                        <div className="w-full h-1.5 rounded bg-[#1a729d]" />
                        <div className="w-full h-1.5 rounded bg-[#cbd5e1]" />
                      </div>
                      <div className="flex-1 p-2 space-y-1.5">
                        <div className="w-12 h-2 rounded bg-[#141414]/80" />
                        <div className="w-full h-6 rounded bg-[#f3f4f6] border border-[#e0e0e0]" />
                      </div>
                    </div>
                  </div>
                )}

                {option.id === "dark" && (
                  <div className="h-full w-full bg-[#0f1419] flex flex-col">
                    <div className="h-4 bg-[#161d24] border-b border-[#2a3441] px-2 flex items-center justify-between">
                      <div className="w-8 h-1.5 rounded bg-[#24a1dd]" />
                      <div className="w-2.5 h-2.5 rounded-full bg-[#24a1dd]" />
                    </div>
                    <div className="flex-1 flex">
                      <div className="w-5 bg-[#1c242e] border-r border-[#2a3441] p-1 space-y-1">
                        <div className="w-full h-1.5 rounded bg-[#24a1dd]" />
                        <div className="w-full h-1.5 rounded bg-[#334155]" />
                      </div>
                      <div className="flex-1 p-2 space-y-1.5">
                        <div className="w-12 h-2 rounded bg-[#f1f5f9]/80" />
                        <div className="w-full h-6 rounded bg-[#161d24] border border-[#2a3441]" />
                      </div>
                    </div>
                  </div>
                )}

                {option.id === "system" && (
                  <div className="h-full w-full flex">
                    <div className="w-1/2 h-full bg-[#ffffff] flex flex-col border-r border-[#24a1dd]/40">
                      <div className="h-4 bg-[#ffffff] border-b border-[#e0e0e0] px-1.5 flex items-center">
                        <div className="w-5 h-1.5 rounded bg-[#1a729d]" />
                      </div>
                      <div className="flex-1 p-1.5 space-y-1">
                        <div className="w-8 h-1.5 rounded bg-[#141414]/80" />
                        <div className="w-full h-5 rounded bg-[#f3f4f6] border border-[#e0e0e0]" />
                      </div>
                    </div>
                    <div className="w-1/2 h-full bg-[#0f1419] flex flex-col">
                      <div className="h-4 bg-[#161d24] border-b border-[#2a3441] px-1.5 flex items-center justify-end">
                        <div className="w-2.5 h-2.5 rounded-full bg-[#24a1dd]" />
                      </div>
                      <div className="flex-1 p-1.5 space-y-1">
                        <div className="w-8 h-1.5 rounded bg-[#f1f5f9]/80" />
                        <div className="w-full h-5 rounded bg-[#161d24] border border-[#2a3441]" />
                      </div>
                    </div>
                  </div>
                )}

                {isSelected && (
                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#24a1dd] text-white flex items-center justify-center shadow">
                    <Check size={12} />
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Icon
                  size={14}
                  className={
                    isSelected
                      ? "text-[#24a1dd]"
                      : "text-[var(--ld-gray-muted)]"
                  }
                />
                <span className="text-[13px] font-semibold text-[var(--ld-gray-dark)]">
                  {option.label}
                </span>
              </div>
              <p className="text-[11px] text-[var(--ld-gray-muted)] mt-1 mb-0 leading-snug">
                {option.description}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
};

const UserSettingsPanel = ({
  activeTab = "profile",
  onTabChange,
  compact = false,
}) => {
  const navTabs = [
    { id: "profile", label: "Profile", icon: User },
    { id: "appearance", label: "Appearance", icon: Palette },
  ];

  return (
    <div
      className={`ld-settings-panel flex flex-col md:flex-row ${
        compact ? "min-h-[420px]" : "min-h-[500px]"
      }`}
    >
      {/* Left Navigation */}
      <aside className="ld-settings-sidebar w-full md:w-52 shrink-0 border-b md:border-b-0 md:border-r border-[var(--ld-gray-border)] p-3 flex md:flex-col gap-1.5 bg-[var(--ld-gray-bg)]/60">
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange?.(tab.id)}
              className={`ld-settings-nav-btn flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium border-0 cursor-pointer transition-all text-left w-full ${
                isActive
                  ? "bg-[var(--ld-primary-subtle)] text-[var(--ld-primary)] font-semibold shadow-xs"
                  : "bg-transparent text-[var(--ld-gray)] hover:bg-[var(--ld-surface)] hover:text-[var(--ld-gray-dark)]"
              }`}
            >
              <Icon size={15} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </aside>

      {/* Right Content Pane */}
      <div className="flex-1 p-5 md:p-6 overflow-y-auto bg-[var(--ld-surface)]">
        {activeTab === "profile" && <ProfileSettingsContent />}
        {activeTab === "appearance" && <AppearanceSettingsContent />}
      </div>
    </div>
  );
};

export default UserSettingsPanel;
