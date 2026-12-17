import React, { useState, useEffect } from "react";
import { Drawer, Tabs, Button, Tooltip } from "antd";
import {
  SettingOutlined,
  CloseOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
} from "@ant-design/icons";
import {
  ProfileSettingsContent,
  AppearanceSettingsContent,
} from "./UserSettingsPanel";
import { User, Palette } from "../common/LucideIcons";

const UserSettingsDrawer = ({ open, initialTab = "profile", onClose }) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={isMaximized ? "78vw" : 460}
      closable={false}
      destroyOnHidden
      className="ld-settings-drawer"
      title={
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SettingOutlined className="text-[#24a1dd]" />
            <span className="ld-font-jura font-bold text-[var(--ld-gray-dark)]">
              Profile & Settings
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Tooltip title={isMaximized ? "Restore width" : "Maximize"}>
              <Button
                type="text"
                size="small"
                icon={
                  isMaximized ? (
                    <FullscreenExitOutlined />
                  ) : (
                    <FullscreenOutlined />
                  )
                }
                onClick={() => setIsMaximized((m) => !m)}
              />
            </Tooltip>
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              onClick={onClose}
            />
          </div>
        </div>
      }
    >
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: "profile",
            label: (
              <span className="inline-flex items-center gap-1.5">
                <User size={14} />
                <span>Profile</span>
              </span>
            ),
            children: <ProfileSettingsContent />,
          },
          {
            key: "appearance",
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Palette size={14} />
                <span>Appearance</span>
              </span>
            ),
            children: <AppearanceSettingsContent singleColumn={!isMaximized} />,
          },
        ]}
      />
    </Drawer>
  );
};

export default UserSettingsDrawer;
