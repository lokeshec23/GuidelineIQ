import React, { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import UserSettingsPanel from "../../components/Settings/UserSettingsPanel";
import { Settings } from "../../components/common/LucideIcons";

const AccountSettingsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState(
    tabParam === "appearance" ? "appearance" : "profile"
  );

  useEffect(() => {
    if (tabParam === "appearance" || tabParam === "profile") {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  const handleTabChange = (nextTab) => {
    setActiveTab(nextTab);
    setSearchParams({ tab: nextTab }, { replace: true });
  };

  return (
    <div className="max-w-5xl mx-auto pb-10">
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--ld-primary-subtle)] text-[var(--ld-primary)] flex items-center justify-center">
            <Settings size={18} />
          </div>
          <div>
            <h2 className="ld-font-jura text-[22px] font-bold leading-tight text-[var(--ld-gray-dark)] m-0">
              Settings
            </h2>
            <p className="text-[12px] text-[var(--ld-gray-muted)] m-0">
              Manage your profile details and application appearance
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--ld-gray-border)] bg-[var(--ld-surface)] overflow-hidden shadow-sm">
        <UserSettingsPanel
          activeTab={activeTab}
          onTabChange={handleTabChange}
        />
      </div>
    </div>
  );
};

export default AccountSettingsPage;
