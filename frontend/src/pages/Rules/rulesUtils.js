export const STATUS_META = {
  draft: {
    label: "Draft",
    tone: "draft",
    nextAction: "Check Rule",
  },
  checked: {
    label: "Checked",
    tone: "checked",
    nextAction: "Sign Off",
  },
  signed_off: {
    label: "Signed Off",
    tone: "signed-off",
    nextAction: null,
  },
  poc_unreviewed: {
    label: "Unreviewed",
    tone: "unreviewed",
    nextAction: null,
  },
};

export function slugifyCategory(category) {
  return (
    "cat-" +
    String(category || "general")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
  );
}

export function triggerBlobDownload(blobData, filename) {
  const url = window.URL.createObjectURL(new Blob([blobData]));
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export function formatRuleDate(date) {
  if (!date) return "-";
  try {
    return new Date(date).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "-";
  }
}

export function formatUsername(identity) {
  if (!identity) return "-";
  const str = String(identity).trim();
  if (!str) return "-";
  return str.includes("@") ? str.split("@")[0] : str;
}
