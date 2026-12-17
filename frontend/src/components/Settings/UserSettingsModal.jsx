import React, { useState, useEffect } from "react";
import { Modal } from "antd";
import { useNavigate } from "react-router-dom";
import UserSettingsPanel from "./UserSettingsPanel";
import { Settings } from "../common/LucideIcons";

const UserSettingsModal = ({ open, initialTab = "profile", onClose }) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const handleOpenFullPage = () => {
    onClose?.();
    navigate(`/account-settings?tab=${activeTab}`);
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={760}
      centered
      destroyOnHidden
      className="ld-settings-modal"
      styles={{
        body: { padding: 0 },
        header: {
          marginBottom: 0,
          padding: "14px 20px",
          borderBottom: "1px solid var(--ld-gray-border)",
        },
      }}
      title={
        <div className="flex items-center justify-between pr-8">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-[var(--ld-primary-subtle)] text-[var(--ld-primary)] flex items-center justify-center">
              <Settings size={15} />
            </span>
            <div>
              <div className="ld-font-jura text-[15px] font-bold text-[var(--ld-gray-dark)] leading-tight">
                Account & Appearance Settings
              </div>
              <div className="text-[11px] font-normal text-[var(--ld-gray-muted)]">
                Profile preferences and Ratelock theme mode
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenFullPage}
            className="text-[11px] font-medium text-[var(--ld-primary)] hover:underline bg-transparent border-0 cursor-pointer px-2 py-1 rounded"
          >
            Open full page
          </button>
        </div>
      }
    >
      <UserSettingsPanel
        activeTab={activeTab}
        onTabChange={setActiveTab}
        compact
      />
    </Modal>
  );
};

export default UserSettingsModal;
