import React from "react";
import { Check, CheckCircle2, Clock } from "../../components/common/LucideIcons";
import { STATUS_META } from "./rulesUtils";

export default function StatusBadge({ status }) {
  const meta = STATUS_META[status] || {
    label: status || "Unknown",
    tone: "unreviewed",
  };
  return (
    <span className={`glr-status-pill glr-status--${meta.tone}`}>
      {status === "signed_off" ? (
        <CheckCircle2 size={13} aria-hidden="true" />
      ) : status === "checked" ? (
        <Check size={13} aria-hidden="true" />
      ) : (
        <Clock size={13} aria-hidden="true" />
      )}
      <span>{meta.label}</span>
    </span>
  );
}
