import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Drawer, Input, Select, Tag, Tooltip, Upload } from "antd";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Check,
  CheckCircle2,
  Eye,
  FileSearch,
  FileText,
  Plus,
  Search,
  Shield,
  Trash2,
} from "../../components/common/LucideIcons";
import DataTable from "../../components/DataTable/DataTable";
import ConfirmModal from "../../components/ConfirmModal";
import { rulesAPI, historyAPI } from "../../services/api";
import { showToast, getErrorMessage } from "../../utils/toast";
import { encodeRecordId } from "../../utils/routeCipher";
import { formatRuleDate, formatUsername } from "./rulesUtils";
import "./GuidelineRulesPage.css";

export default function GuidelineRulesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const searchInputRef = useRef(null);

  const [activeTab, setActiveTab] = useState(location.state?.activeTab || "rules");

  // Registries & Runs state
  const [registries, setRegistries] = useState([]);
  const [loadingRegistries, setLoadingRegistries] = useState(false);
  const [registriesError, setRegistriesError] = useState(null);
  const [runsList, setRunsList] = useState([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [runsError, setRunsError] = useState(null);

  // Search & pagination state per tab
  const [registrySearch, setRegistrySearch] = useState("");
  const [runSearch, setRunSearch] = useState("");
  const [registryPagination, setRegistryPagination] = useState({ current: 1, pageSize: 10 });
  const [runPagination, setRunPagination] = useState({ current: 1, pageSize: 10 });

  // Extraction drawer & form
  const [extractDrawerOpen, setExtractDrawerOpen] = useState(false);
  const [ingestList, setIngestList] = useState([]);
  const [ingestLoadError, setIngestLoadError] = useState(null);
  const [extractMode, setExtractMode] = useState("pdf"); // "pdf" | "ingest"
  const [selectedIngestId, setSelectedIngestId] = useState(null);
  const [pdfFile, setPdfFile] = useState(null);
  const [guidelineName, setGuidelineName] = useState("");
  const [versionLabel, setVersionLabel] = useState("v1.0");
  const [lender, setLender] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState(null);
  const [extractProgress, setExtractProgress] = useState(0);
  const [extractMessage, setExtractMessage] = useState("");
  const [extractMeta, setExtractMeta] = useState({
    phase: "preparing",
    completed_chunks: 0,
    total_chunks: 0,
    total_pages: 0,
    candidates_found: 0,
  });
  const extractEsRef = useRef(null);
  const extractPollRef = useRef(null);
  const extractTimeoutRef = useRef(null);
  const extractFinishedRef = useRef(false);

  // New loan tape run state
  const [runTargetRid, setRunTargetRid] = useState(null);
  const [tapeFile, setTapeFile] = useState(null);
  const [runningTape, setRunningTape] = useState(false);
  const [tapeError, setTapeError] = useState(null);

  // Delete confirmations
  const [recordToDelete, setRecordToDelete] = useState(null); // { type: "registry" | "run", record }
  const [deleteAllModalOpen, setDeleteAllModalOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);

  useEffect(() => {
    if (location.state?.activeTab) {
      setActiveTab(location.state.activeTab);
    }
  }, [location.state]);

  const loadRegistries = useCallback(async () => {
    setLoadingRegistries(true);
    setRegistriesError(null);
    try {
      const res = await rulesAPI.listRegistries();
      const items = res.data || [];
      setRegistries(items);
      setRunTargetRid((prev) => {
        if (prev && items.some((r) => r.id === prev)) return prev;
        return items[0]?.id || null;
      });
    } catch (err) {
      const msg = getErrorMessage(err);
      setRegistriesError(msg);
      showToast.error(msg);
    } finally {
      setLoadingRegistries(false);
    }
  }, []);

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    setRunsError(null);
    try {
      const res = await rulesAPI.listRuns();
      setRunsList(res.data || []);
    } catch (err) {
      const msg = getErrorMessage(err);
      setRunsError(msg);
      showToast.error(msg);
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  const loadIngestHistory = useCallback(async () => {
    setIngestLoadError(null);
    try {
      const res = await historyAPI.getIngestHistory({ page: 1, page_size: 50 });
      setIngestList(res.data?.items || []);
    } catch (err) {
      setIngestLoadError(getErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    loadRegistries();
    loadRuns();
    loadIngestHistory();
  }, [loadRegistries, loadRuns, loadIngestHistory]);

  // Ctrl+F shortcut to focus search box (matches DashboardPage)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && !extractDrawerOpen) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [extractDrawerOpen]);

  const registryMap = useMemo(() => {
    const map = new Map();
    for (const r of registries) {
      map.set(r.id, r);
    }
    return map;
  }, [registries]);

  const filteredRegistries = useMemo(() => {
    const q = registrySearch.trim().toLowerCase();
    if (!q) return registries;
    return registries.filter((r) =>
      [r.guideline_name, r.lender, r.version_label, r.guideline_id, r.created_by]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [registries, registrySearch]);

  const filteredRuns = useMemo(() => {
    const q = runSearch.trim().toLowerCase();
    if (!q) return runsList;
    return runsList.filter((run) => {
      const reg = registryMap.get(run.registry_id);
      return [
        run.tape_filename,
        run.started_by,
        run.status,
        reg?.guideline_name,
        reg?.version_label,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [runsList, runSearch, registryMap]);

  const safeRegistryPagination = useMemo(() => {
    const pageSize = Math.max(1, registryPagination.pageSize || 10);
    const maxPage = Math.max(1, Math.ceil(filteredRegistries.length / pageSize));
    return {
      current: Math.min(Math.max(1, registryPagination.current || 1), maxPage),
      pageSize,
    };
  }, [registryPagination, filteredRegistries.length]);

  const safeRunPagination = useMemo(() => {
    const pageSize = Math.max(1, runPagination.pageSize || 10);
    const maxPage = Math.max(1, Math.ceil(filteredRuns.length / pageSize));
    return {
      current: Math.min(Math.max(1, runPagination.current || 1), maxPage),
      pageSize,
    };
  }, [runPagination, filteredRuns.length]);

  const handleRegistryTableChange = useCallback((pag) => {
    setRegistryPagination((prev) => ({
      current: pag?.current || 1,
      pageSize: pag?.pageSize || prev.pageSize,
    }));
  }, []);

  const handleRunTableChange = useCallback((pag) => {
    setRunPagination((prev) => ({
      current: pag?.current || 1,
      pageSize: pag?.pageSize || prev.pageSize,
    }));
  }, []);

  const handleViewRegistry = useCallback(
    (record) => {
      if (!record?.id) {
        showToast.warning("Registry ID is missing");
        return;
      }
      navigate(`/rules/registry/${encodeRecordId(record.id)}`, {
        state: { registry: record },
      });
    },
    [navigate]
  );

  const handleViewRun = useCallback(
    (record) => {
      if (!record?.id) {
        showToast.warning("Run ID is missing");
        return;
      }
      navigate(`/rules/runs/${encodeRecordId(record.id)}`, {
        state: { runSummary: record },
      });
    },
    [navigate]
  );

  const handleConfirmDelete = async () => {
    if (!recordToDelete) return;
    setDeleteLoading(true);
    try {
      if (recordToDelete.type === "registry") {
        await rulesAPI.deleteRegistry(recordToDelete.record.id);
        showToast.success("Guideline rule registry deleted.");
        await Promise.all([loadRegistries(), loadRuns()]);
      } else {
        await rulesAPI.deleteRun(recordToDelete.record.id);
        showToast.success("Loan tape evaluation run deleted.");
        await loadRuns();
      }
      setRecordToDelete(null);
    } catch (err) {
      showToast.error(getErrorMessage(err));
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleConfirmDeleteAll = async () => {
    setDeleteLoading(true);
    try {
      if (activeTab === "rules") {
        await rulesAPI.deleteAllRegistries();
        showToast.success("All guideline rule registries deleted.");
        await Promise.all([loadRegistries(), loadRuns()]);
      } else {
        await rulesAPI.deleteAllRuns();
        showToast.success("All loan tape evaluation runs deleted.");
        await loadRuns();
      }
      setDeleteAllModalOpen(false);
    } catch (err) {
      showToast.error(getErrorMessage(err));
    } finally {
      setDeleteLoading(false);
    }
  };

  const cleanupExtractListeners = useCallback(() => {
    if (extractEsRef.current) {
      extractEsRef.current.close();
      extractEsRef.current = null;
    }
    if (extractPollRef.current) {
      clearInterval(extractPollRef.current);
      extractPollRef.current = null;
    }
    if (extractTimeoutRef.current) {
      clearTimeout(extractTimeoutRef.current);
      extractTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cleanupExtractListeners();
  }, [cleanupExtractListeners]);

  const applyExtractProgressPayload = useCallback((data) => {
    if (!data || typeof data !== "object") return;
    if (typeof data.progress === "number") {
      const clamped = Math.max(0, Math.min(100, Math.round(data.progress)));
      setExtractProgress((prev) => Math.max(prev, clamped));
    }
    if (data.message) {
      setExtractMessage(data.message);
    }
    setExtractMeta((prev) => ({
      phase: data.phase || prev.phase,
      completed_chunks: data.completed_chunks ?? prev.completed_chunks,
      total_chunks: data.total_chunks ?? prev.total_chunks,
      total_pages: data.total_pages ?? prev.total_pages,
      candidates_found: data.candidates_found ?? prev.candidates_found,
    }));
  }, []);

  const handleExtractRules = async () => {
    setExtractError(null);
    const formData = new FormData();
    if (extractMode === "pdf") {
      if (!pdfFile) {
        const msg = "Please select a guideline PDF file.";
        setExtractError(msg);
        showToast.error(msg);
        return;
      }
      if (!String(pdfFile.name || "").toLowerCase().endsWith(".pdf")) {
        const msg = "Only PDF guideline files are supported for rule extraction.";
        setExtractError(msg);
        showToast.error(msg);
        return;
      }
      if (typeof pdfFile.size === "number" && pdfFile.size === 0) {
        const msg = "The selected PDF file is empty.";
        setExtractError(msg);
        showToast.error(msg);
        return;
      }
      formData.append("file", pdfFile);
      if (guidelineName.trim()) formData.append("guideline_name", guidelineName.trim());
      if (versionLabel.trim()) formData.append("version_label", versionLabel.trim());
      if (lender.trim()) formData.append("lender", lender.trim());
    } else {
      if (!selectedIngestId) {
        const msg = "Please select an ingested guideline.";
        setExtractError(msg);
        showToast.error(msg);
        return;
      }
      formData.append("ingest_id", selectedIngestId);
    }

    cleanupExtractListeners();
    extractFinishedRef.current = false;
    setExtracting(true);
    setExtractProgress(2);
    setExtractMessage("Uploading guideline and starting extraction...");
    setExtractMeta({
      phase: "preparing",
      completed_chunks: 0,
      total_chunks: 0,
      total_pages: 0,
      candidates_found: 0,
    });

    const finalizeSuccess = (payload, summaryMessage) => {
      if (extractFinishedRef.current) return;
      extractFinishedRef.current = true;
      cleanupExtractListeners();
      setExtractProgress(100);
      setExtractMessage(summaryMessage || "Extraction complete.");
      setExtractMeta((prev) => ({ ...prev, phase: "completed" }));

      extractTimeoutRef.current = setTimeout(async () => {
        const resultData = payload || {};
        showToast.success(
          `Extracted ${resultData.registry?.rules?.length || 0} rules (${
            resultData.rejected?.length || 0
          } rejected).`
        );
        setPdfFile(null);
        setExtractError(null);
        setExtractDrawerOpen(false);
        setExtracting(false);
        try {
          await loadRegistries();
        } catch {
          // loadRegistries sets its own error state
        }
        if (resultData.registry_id) {
          navigate(`/rules/registry/${encodeRecordId(resultData.registry_id)}`, {
            state: { registryDetail: resultData },
          });
        }
      }, 350);
    };

    const finalizeFailure = (errorMessage) => {
      if (extractFinishedRef.current) return;
      extractFinishedRef.current = true;
      cleanupExtractListeners();
      const msg = errorMessage || "Rule extraction failed.";
      setExtracting(false);
      setExtractError(msg);
      showToast.error(msg);
    };

    const handleProgressUpdate = (data) => {
      if (!data || extractFinishedRef.current) return;
      applyExtractProgressPayload(data);
      if (data.status === "completed") {
        finalizeSuccess(data.result, data.message);
      } else if (data.status === "failed" || data.status === "cancelled") {
        finalizeFailure(data.error || data.message || "Rule extraction failed.");
      }
    };

    const startPollingFallback = (sessionId) => {
      if (extractPollRef.current || extractFinishedRef.current) return;
      let consecutiveErrors = 0;
      extractPollRef.current = setInterval(async () => {
        if (extractFinishedRef.current) {
          cleanupExtractListeners();
          return;
        }
        try {
          const statusRes = await rulesAPI.getExtractStatus(sessionId);
          consecutiveErrors = 0;
          handleProgressUpdate(statusRes.data);
        } catch (pollErr) {
          consecutiveErrors += 1;
          const isNotFound = pollErr?.response?.status === 404;
          if ((isNotFound && consecutiveErrors >= 2) || consecutiveErrors >= 3) {
            finalizeFailure(
              isNotFound
                ? "Extraction session not found or expired."
                : getErrorMessage(pollErr)
            );
          }
        }
      }, 1000);
    };

    try {
      const startRes = await rulesAPI.startExtractRules(formData);
      const sessionId = startRes.data?.session_id;
      if (!sessionId) {
        throw new Error("Missing extraction session ID from server.");
      }

      setExtractProgress((prev) => Math.max(prev, 4));
      setExtractMessage(startRes.data?.message || "Queued rule extraction...");

      const es = rulesAPI.createExtractProgressStream(sessionId);
      extractEsRef.current = es;

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          handleProgressUpdate(data);
        } catch (parseErr) {
          console.error("Failed to parse rule extraction progress:", parseErr);
        }
      };

      es.onerror = () => {
        if (extractEsRef.current) {
          extractEsRef.current.close();
          extractEsRef.current = null;
        }
        if (!extractFinishedRef.current) {
          startPollingFallback(sessionId);
        }
      };
    } catch (err) {
      cleanupExtractListeners();
      setExtracting(false);
      const msg = getErrorMessage(err);
      setExtractError(msg);
      showToast.error(msg);
    }
  };

  const handleRunTape = async () => {
    setTapeError(null);
    if (!runTargetRid) {
      const msg = "Please select a rule registry first.";
      setTapeError(msg);
      showToast.error(msg);
      return;
    }
    if (!tapeFile) {
      const msg = "Please select a _MASKED.xlsx loan tape file.";
      setTapeError(msg);
      showToast.error(msg);
      return;
    }
    if (!String(tapeFile.name || "").toLowerCase().endsWith(".xlsx")) {
      const msg = "Loan tape must be an .xlsx file.";
      setTapeError(msg);
      showToast.error(msg);
      return;
    }
    if (typeof tapeFile.size === "number" && tapeFile.size === 0) {
      const msg = "The selected loan tape file is empty.";
      setTapeError(msg);
      showToast.error(msg);
      return;
    }
    setRunningTape(true);
    try {
      const formData = new FormData();
      formData.append("file", tapeFile);
      const res = await rulesAPI.uploadAndRunTape(runTargetRid, formData);
      const data = res.data;
      showToast.success(`Processed ${data.loans?.length || 0} loans.`);
      setTapeFile(null);
      await loadRuns();
      if (data.run_id) {
        navigate(`/rules/runs/${encodeRecordId(data.run_id)}`, {
          state: { run: data },
        });
      }
    } catch (err) {
      const msg = getErrorMessage(err);
      setTapeError(msg);
      showToast.error(msg);
    } finally {
      setRunningTape(false);
    }
  };

  const registryColumns = useMemo(
    () => [
      {
        title: "S.no",
        key: "index",
        width: 75,
        render: (_, __, index) =>
          (safeRegistryPagination.current - 1) * safeRegistryPagination.pageSize + index + 1,
      },
      {
        title: "Guideline Name",
        dataIndex: "guideline_name",
        key: "guideline_name",
        sorter: (a, b) =>
          String(a.guideline_name || "").localeCompare(String(b.guideline_name || "")),
        render: (text) => <span className="glr-table-primary">{text || "-"}</span>,
      },
      {
        title: "Lender",
        dataIndex: "lender",
        key: "lender",
        width: 150,
        sorter: (a, b) => String(a.lender || "").localeCompare(String(b.lender || "")),
        render: (text) => text || "-",
      },
      {
        title: "Version",
        dataIndex: "version_label",
        key: "version_label",
        width: 120,
        align: "center",
        sorter: (a, b) =>
          String(a.version_label || a.guideline_id || "").localeCompare(
            String(b.version_label || b.guideline_id || "")
          ),
        render: (val, record) => val || record.guideline_id || "-",
      },
      {
        title: "Total Rules",
        dataIndex: "rule_count",
        key: "rule_count",
        width: 110,
        align: "center",
        sorter: (a, b) => (a.rule_count || 0) - (b.rule_count || 0),
        render: (val) => val ?? 0,
      },
      {
        title: "Automated",
        dataIndex: "executable_count",
        key: "executable_count",
        width: 110,
        align: "center",
        sorter: (a, b) => (a.executable_count || 0) - (b.executable_count || 0),
        render: (val) => val ?? 0,
      },
      {
        title: "Signed Off",
        dataIndex: "signed_off_count",
        key: "signed_off_count",
        width: 130,
        align: "center",
        sorter: (a, b) => (a.signed_off_count || 0) - (b.signed_off_count || 0),
        render: (val, record) => {
          const total = record.rule_count || 0;
          const signed = val || 0;
          const allSigned = total > 0 && signed === total;
          return (
            <Tag color={allSigned ? "green" : signed > 0 ? "blue" : "gold"}>
              {signed} / {total}
            </Tag>
          );
        },
      },
      {
        title: "Created By",
        dataIndex: "created_by",
        key: "created_by",
        width: 160,
        render: formatUsername,
      },
      {
        title: "Date",
        dataIndex: "created_at",
        key: "created_at",
        width: 175,
        sorter: (a, b) =>
          new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
        render: formatRuleDate,
      },
      {
        title: "Action",
        key: "actions",
        width: 140,
        fixed: "right",
        render: (_, record) => (
          <div className="flex items-center gap-1.5">
            <Tooltip title="View Rules & Details">
              <button
                type="button"
                onClick={() => handleViewRegistry(record)}
                className="ld-table-action-link"
              >
                <Eye size={13} />
                <span>View</span>
              </button>
            </Tooltip>
            <span className="text-[var(--ld-gray-border)]">|</span>
            <Tooltip title="Delete Registry">
              <button
                type="button"
                onClick={() => setRecordToDelete({ type: "registry", record })}
                className="ld-table-action-link ld-table-action-link--danger"
              >
                <Trash2 size={13} />
                <span>Delete</span>
              </button>
            </Tooltip>
          </div>
        ),
      },
    ],
    [handleViewRegistry, safeRegistryPagination]
  );

  const runColumns = useMemo(
    () => [
      {
        title: "S.no",
        key: "index",
        width: 75,
        render: (_, __, index) =>
          (safeRunPagination.current - 1) * safeRunPagination.pageSize + index + 1,
      },
      {
        title: "Loan Tape File",
        dataIndex: "tape_filename",
        key: "tape_filename",
        sorter: (a, b) =>
          String(a.tape_filename || "").localeCompare(String(b.tape_filename || "")),
        render: (text) => (
          <Tag className="file-tag">
            <FileText size={11} />
            <span>{text || "-"}</span>
          </Tag>
        ),
      },
      {
        title: "Guideline Registry",
        dataIndex: "registry_id",
        key: "registry_id",
        sorter: (a, b) => {
          const nameA = registryMap.get(a.registry_id)?.guideline_name || a.registry_id || "";
          const nameB = registryMap.get(b.registry_id)?.guideline_name || b.registry_id || "";
          return nameA.localeCompare(nameB);
        },
        render: (rid) => {
          const reg = registryMap.get(rid);
          if (!reg) return rid || "-";
          return `${reg.guideline_name}${reg.version_label ? ` (${reg.version_label})` : ""}`;
        },
      },
      {
        title: "Loans",
        key: "loans",
        width: 90,
        align: "center",
        sorter: (a, b) => (a.summary?.loans || 0) - (b.summary?.loans || 0),
        render: (_, record) => record.summary?.loans ?? 0,
      },
      {
        title: "FAIL",
        key: "fail",
        width: 90,
        align: "center",
        sorter: (a, b) =>
          (a.summary?.outcomes?.FAIL || 0) - (b.summary?.outcomes?.FAIL || 0),
        render: (_, record) => {
          const val = record.summary?.outcomes?.FAIL ?? 0;
          return <Tag color={val > 0 ? "red" : "default"}>{val}</Tag>;
        },
      },
      {
        title: "REVIEW",
        key: "review",
        width: 95,
        align: "center",
        sorter: (a, b) =>
          (a.summary?.outcomes?.REVIEW || 0) - (b.summary?.outcomes?.REVIEW || 0),
        render: (_, record) => {
          const val = record.summary?.outcomes?.REVIEW ?? 0;
          return <Tag color={val > 0 ? "gold" : "default"}>{val}</Tag>;
        },
      },
      {
        title: "CLEAN",
        key: "clean",
        width: 95,
        align: "center",
        sorter: (a, b) =>
          (a.summary?.outcomes?.CLEAN || 0) - (b.summary?.outcomes?.CLEAN || 0),
        render: (_, record) => {
          const val = record.summary?.outcomes?.CLEAN ?? 0;
          return <Tag color={val > 0 ? "green" : "default"}>{val}</Tag>;
        },
      },
      {
        title: "Run By",
        dataIndex: "started_by",
        key: "started_by",
        width: 150,
        render: formatUsername,
      },
      {
        title: "Date",
        dataIndex: "started_at",
        key: "started_at",
        width: 175,
        sorter: (a, b) =>
          new Date(a.started_at || 0).getTime() - new Date(b.started_at || 0).getTime(),
        render: formatRuleDate,
      },
      {
        title: "Action",
        key: "actions",
        width: 140,
        fixed: "right",
        render: (_, record) => (
          <div className="flex items-center gap-1.5">
            <Tooltip title="View Evaluation Results">
              <button
                type="button"
                onClick={() => handleViewRun(record)}
                className="ld-table-action-link"
              >
                <Eye size={13} />
                <span>View</span>
              </button>
            </Tooltip>
            <span className="text-[var(--ld-gray-border)]">|</span>
            <Tooltip title="Delete Run">
              <button
                type="button"
                onClick={() => setRecordToDelete({ type: "run", record })}
                className="ld-table-action-link ld-table-action-link--danger"
              >
                <Trash2 size={13} />
                <span>Delete</span>
              </button>
            </Tooltip>
          </div>
        ),
      },
    ],
    [registryMap, handleViewRun, safeRunPagination]
  );

  const activeSearchValue = activeTab === "rules" ? registrySearch : runSearch;
  const setActiveSearchValue = useCallback(
    (value) => {
      if (activeTab === "rules") {
        setRegistrySearch(value);
        setRegistryPagination((prev) => ({ ...prev, current: 1 }));
      } else {
        setRunSearch(value);
        setRunPagination((prev) => ({ ...prev, current: 1 }));
      }
    },
    [activeTab]
  );
  const activeCount = activeTab === "rules" ? registries.length : runsList.length;

  const extractSourceLabel = useMemo(() => {
    if (extractMode === "pdf") {
      return guidelineName.trim() || pdfFile?.name || "Guideline PDF";
    }
    const found = ingestList.find((item) => item.id === selectedIngestId);
    if (!found) return "Ingested Guideline";
    return `${found.investor || "Guideline"} ${found.version || ""} — ${
      found.uploadedFile || found.id
    }`.trim();
  }, [extractMode, guidelineName, pdfFile, ingestList, selectedIngestId]);

  const extractStages = useMemo(() => {
    const phaseOrder = ["preparing", "extracting", "validating", "saving", "completed"];
    const currentIdx = Math.max(0, phaseOrder.indexOf(extractMeta.phase || "preparing"));
    const defs = [
      {
        key: "preparing",
        label: "Parse guideline pages",
        detail:
          extractMeta.total_pages > 0
            ? `${extractMeta.total_pages} pages ready`
            : "Extracting readable guideline text",
      },
      {
        key: "extracting",
        label: "Analyze page windows",
        detail:
          extractMeta.total_chunks > 0
            ? `${extractMeta.completed_chunks} of ${extractMeta.total_chunks} windows`
            : "Identifying documents, elements & rules",
      },
      {
        key: "validating",
        label: "Verify quotes & DSL",
        detail:
          extractMeta.candidates_found > 0
            ? `${extractMeta.candidates_found} candidate rules checked`
            : "Checking exact quotes & machine logic",
      },
      {
        key: "saving",
        label: "Save rule registry",
        detail: "Storing draft rules and audit trail",
      },
    ];
    return defs.map((stage, idx) => {
      let state = "pending";
      if (extractProgress >= 100 || currentIdx > idx) {
        state = "done";
      } else if (currentIdx === idx) {
        state = "active";
      }
      return { ...stage, state };
    });
  }, [extractMeta, extractProgress]);

  return (
    <div className="glr-dashboard-container">
      {/* 1. Page Header Row (matches DashboardPage) */}
      <div className="ld-page-header-row">
        <div>
          <h1 className="ld-font-jura text-[24px] font-bold leading-[32px] text-[var(--ld-gray-dark)] m-0">
            Guidelines &amp; Rules
          </h1>
          <p className="glr-subtitle">
            Manage extracted rule registries and evaluate PII-masked loan tapes.
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          <Button
            type="primary"
            icon={<Plus size={14} />}
            onClick={() => {
              setExtractError(null);
              setExtractDrawerOpen(true);
            }}
          >
            Extract Rules
          </Button>
        </div>
      </div>

      {/* 2. KPI Stat Cards & Table Toolbar Row (matches DashboardPage) */}
      <div className="ld-stat-cards-toolbar-row">
        <div className="ld-stat-cards-row">
          <button
            type="button"
            onClick={() => setActiveTab("rules")}
            className={`ld-stat-card ${activeTab === "rules" ? "ld-stat-card--selected" : ""}`}
            style={{ borderLeftColor: "var(--ld-primary)" }}
          >
            <div className="flex items-center gap-2.5">
              <span className="ld-stat-card__icon ld-stat-card__icon--ingest">
                <Shield size={15} />
              </span>
              <div>
                <div className="ld-stat-card__title ld-stat-card__title--ingest">
                  Rule Extraction &amp; Review
                </div>
                <div className="ld-stat-card__value">{registries.length}</div>
              </div>
            </div>
            <div className="ld-stat-card__sub">Rule Registries</div>
            {activeTab === "rules" && (
              <svg className="ld-stat-card__wave" width="70" height="36" viewBox="0 0 70 36" fill="none">
                <path d="M0 36C18 18 38 30 70 4V36H0Z" fill="#ffffff" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("tape")}
            className={`ld-stat-card ${activeTab === "tape" ? "ld-stat-card--selected" : ""}`}
            style={{ borderLeftColor: "var(--ld-teal)" }}
          >
            <div className="flex items-center gap-2.5">
              <span className="ld-stat-card__icon ld-stat-card__icon--compare">
                <CheckCircle2 size={15} />
              </span>
              <div>
                <div className="ld-stat-card__title ld-stat-card__title--compare">
                  Loan Tape Evaluation
                </div>
                <div className="ld-stat-card__value">{runsList.length}</div>
              </div>
            </div>
            <div className="ld-stat-card__sub">Evaluation Runs</div>
            {activeTab === "tape" && (
              <svg className="ld-stat-card__wave" width="70" height="36" viewBox="0 0 70 36" fill="none">
                <path d="M0 36C18 18 38 30 70 4V36H0Z" fill="#ffffff" />
              </svg>
            )}
          </button>
        </div>

        {/* Search... (Ctrl+F) + Delete All */}
        <div className="ld-table-toolbar">
          <Input
            ref={searchInputRef}
            placeholder="Search... (Ctrl+F)"
            prefix={<Search size={14} className="text-[var(--ld-gray-muted)]" />}
            value={activeSearchValue}
            onChange={(e) => setActiveSearchValue(e.target.value)}
            allowClear
            className="ld-search-box"
          />
          <Button
            danger
            icon={<Trash2 size={14} />}
            onClick={() => setDeleteAllModalOpen(true)}
            disabled={activeCount === 0}
          >
            Delete All
          </Button>
        </div>
      </div>

      {/* 3. Tab Body: Dashboard-style Data Tables */}
      {activeTab === "rules" ? (
        <div className="glr-table-section">
          {registriesError && (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: 12 }}
              message="Failed to Load Rule Registries"
              description={registriesError}
              action={
                <Button size="small" onClick={loadRegistries}>
                  Retry
                </Button>
              }
            />
          )}
          <DataTable
            tableId="rules_registries"
            columns={registryColumns}
            dataSource={filteredRegistries}
            rowKey="id"
            serverSide={false}
            pagination={safeRegistryPagination}
            onChange={handleRegistryTableChange}
            scroll={{ x: "max-content", y: "calc(100dvh - 320px)" }}
            className="history-table responsive-table"
            loading={loadingRegistries}
          />
        </div>
      ) : (
        <div className="glr-tape-tab-stack">
          {/* Compact Upload & Run Bar */}
          <div className="glr-card glr-run-launcher">
            <div className="glr-run-launcher-head">
              <div>
                <h2 className="glr-section-heading">Run Rules on PII-Masked Loan Tape</h2>
                <p className="glr-ref-subtitle">
                  Filename must contain <code>_MASKED</code> and include a{" "}
                  <code>PII_Mask_Log</code> sheet.
                </p>
              </div>
            </div>

            <div className="glr-tape-controls">
              <Select
                className="glr-run-registry-select"
                placeholder="Select rule registry to apply"
                value={runTargetRid}
                onChange={(val) => {
                  setRunTargetRid(val);
                  setTapeError(null);
                }}
                options={registries.map((r) => ({
                  value: r.id,
                  label: `${r.guideline_name} (${r.version_label || r.guideline_id}) — ${r.rule_count} rules`,
                }))}
              />
              <Upload
                accept=".xlsx"
                maxCount={1}
                beforeUpload={(f) => {
                  setTapeFile(f);
                  setTapeError(null);
                  return false;
                }}
                onRemove={() => {
                  setTapeFile(null);
                  setTapeError(null);
                }}
                fileList={tapeFile ? [tapeFile] : []}
              >
                <Button icon={<FileText size={14} />}>Select _MASKED.xlsx Tape</Button>
              </Upload>
              <Button
                type="primary"
                icon={<FileSearch size={14} />}
                loading={runningTape}
                onClick={handleRunTape}
              >
                {runningTape ? "Evaluating Loans..." : "Upload & Run Rules"}
              </Button>
            </div>

            {tapeError && (
              <Alert
                type="error"
                showIcon
                closable
                onClose={() => setTapeError(null)}
                style={{ marginTop: 12 }}
                message="Tape Rejected"
                description={tapeError}
              />
            )}
          </div>

          <div className="glr-table-section">
            {runsError && (
              <Alert
                type="error"
                showIcon
                style={{ marginBottom: 12 }}
                message="Failed to Load Evaluation Runs"
                description={runsError}
                action={
                  <Button size="small" onClick={loadRuns}>
                    Retry
                  </Button>
                }
              />
            )}
            <DataTable
              tableId="rules_runs"
              columns={runColumns}
              dataSource={filteredRuns}
              rowKey="id"
              serverSide={false}
              pagination={safeRunPagination}
              onChange={handleRunTableChange}
              scroll={{ x: "max-content", y: "calc(100dvh - 440px)" }}
              className="history-table responsive-table"
              loading={loadingRuns}
            />
          </div>
        </div>
      )}

      {/* Extract Rules Slide-Over Drawer */}
      <Drawer
        title="Extract Rules from Guideline"
        open={extractDrawerOpen}
        onClose={() => {
          if (!extracting) {
            setExtractError(null);
            setExtractDrawerOpen(false);
          }
        }}
        closable={!extracting}
        maskClosable={!extracting}
        keyboard={!extracting}
        width={480}
        destroyOnClose={false}
        footer={
          <div className="glr-drawer-footer">
            <Button
              onClick={() => {
                setExtractError(null);
                setExtractDrawerOpen(false);
              }}
              disabled={extracting}
            >
              Cancel
            </Button>
            <Button
              type="primary"
              icon={<FileSearch size={14} />}
              loading={extracting}
              onClick={handleExtractRules}
            >
              {extracting ? `Extracting (${extractProgress}%)` : "Extract Rules"}
            </Button>
          </div>
        }
      >
        {extracting ? (
          <div className="glr-extract-progress-card" role="status" aria-live="polite">
            <div className="glr-extract-progress-head">
              <div className="glr-extract-source-meta">
                <span className="glr-extract-source-tag">
                  {extractMode === "pdf" ? "PDF Upload" : "Ingest History"}
                </span>
                <div className="glr-extract-source-name" title={extractSourceLabel}>
                  {extractSourceLabel}
                </div>
              </div>
              <div className="glr-extract-percent ld-font-jura" aria-hidden="true">
                {extractProgress}
                <span className="glr-extract-percent-unit">%</span>
              </div>
            </div>

            <div
              className="glr-extract-track"
              role="progressbar"
              aria-label="Rule extraction progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={extractProgress}
            >
              <div
                className={`glr-extract-fill ${
                  extractProgress >= 100 ? "is-complete" : "is-active"
                }`}
                style={{ width: `${extractProgress}%` }}
              />
            </div>

            <p className="glr-extract-status-text">{extractMessage}</p>

            <div className="glr-extract-telemetry">
              <div className="glr-extract-stat">
                <span className="glr-extract-stat-label">Pages</span>
                <span className="glr-extract-stat-value">
                  {extractMeta.total_pages > 0 ? extractMeta.total_pages : "—"}
                </span>
              </div>
              <div className="glr-extract-stat">
                <span className="glr-extract-stat-label">Windows</span>
                <span className="glr-extract-stat-value">
                  {extractMeta.total_chunks > 0
                    ? `${extractMeta.completed_chunks}/${extractMeta.total_chunks}`
                    : "—"}
                </span>
              </div>
              <div className="glr-extract-stat">
                <span className="glr-extract-stat-label">Candidates</span>
                <span className="glr-extract-stat-value">
                  {extractMeta.total_chunks > 0 || extractMeta.candidates_found > 0
                    ? extractMeta.candidates_found
                    : "—"}
                </span>
              </div>
            </div>

            <ol className="glr-extract-steps" aria-label="Extraction stages">
              {extractStages.map((stage) => (
                <li
                  key={stage.key}
                  className={`glr-extract-step glr-extract-step--${stage.state}`}
                >
                  <span className="glr-extract-step-icon" aria-hidden="true">
                    {stage.state === "done" ? (
                      <Check size={12} />
                    ) : (
                      <span className="glr-extract-step-dot" />
                    )}
                  </span>
                  <div className="glr-extract-step-copy">
                    <div className="glr-extract-step-label">{stage.label}</div>
                    <div className="glr-extract-step-detail">{stage.detail}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <>
            <p className="glr-drawer-intro">
              Only guideline text is analyzed to build structured rules. Loan tape data stays inside
              your environment.
            </p>

            <div className="glr-mode-switch" role="group" aria-label="Extraction source">
              <button
                type="button"
                aria-pressed={extractMode === "pdf"}
                className={extractMode === "pdf" ? "is-active" : ""}
                onClick={() => {
                  setExtractMode("pdf");
                  setExtractError(null);
                }}
              >
                Upload Guideline PDF
              </button>
              <button
                type="button"
                aria-pressed={extractMode === "ingest"}
                className={extractMode === "ingest" ? "is-active" : ""}
                onClick={() => {
                  setExtractMode("ingest");
                  setExtractError(null);
                }}
              >
                From Ingest History
              </button>
            </div>

            {extractError && (
              <Alert
                type="error"
                showIcon
                closable
                onClose={() => setExtractError(null)}
                style={{ marginBottom: 14 }}
                message="Rule Extraction Failed"
                description={extractError}
              />
            )}

            {extractMode === "pdf" ? (
              <div className="glr-drawer-fields">
                <div className="glr-field-group">
                  <label className="glr-field-label">Guideline PDF</label>
                  <Upload
                    accept=".pdf"
                    maxCount={1}
                    beforeUpload={(f) => {
                      setPdfFile(f);
                      setExtractError(null);
                      return false;
                    }}
                    onRemove={() => {
                      setPdfFile(null);
                      setExtractError(null);
                    }}
                    fileList={pdfFile ? [pdfFile] : []}
                  >
                    <Button icon={<FileText size={14} />}>Select PDF File</Button>
                  </Upload>
                </div>
                <div className="glr-field-group">
                  <label className="glr-field-label" htmlFor="glr-guideline-name">
                    Guideline Name (optional)
                  </label>
                  <Input
                    id="glr-guideline-name"
                    placeholder="e.g. FNMA Selling Guide"
                    value={guidelineName}
                    onChange={(e) => setGuidelineName(e.target.value)}
                  />
                </div>
                <div className="glr-field-row">
                  <div className="glr-field-group">
                    <label className="glr-field-label" htmlFor="glr-version-label">
                      Version
                    </label>
                    <Input
                      id="glr-version-label"
                      placeholder="e.g. v2.8"
                      value={versionLabel}
                      onChange={(e) => setVersionLabel(e.target.value)}
                    />
                  </div>
                  <div className="glr-field-group">
                    <label className="glr-field-label" htmlFor="glr-lender">
                      Lender (optional)
                    </label>
                    <Input
                      id="glr-lender"
                      placeholder="e.g. Investor A"
                      value={lender}
                      onChange={(e) => setLender(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="glr-field-group">
                {ingestLoadError && (
                  <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message="Could Not Load Ingest History"
                    description={ingestLoadError}
                    action={
                      <Button size="small" onClick={loadIngestHistory}>
                        Retry
                      </Button>
                    }
                  />
                )}
                <label className="glr-field-label">Ingested Guideline Record</label>
                <Select
                  style={{ width: "100%" }}
                  placeholder="Select an ingested guideline record"
                  value={selectedIngestId}
                  onChange={(val) => {
                    setSelectedIngestId(val);
                    setExtractError(null);
                  }}
                  options={ingestList.map((item) => ({
                    value: item.id,
                    label: `${item.investor || "Guideline"} ${item.version || ""} — ${
                      item.uploadedFile || item.id
                    }`,
                  }))}
                />
              </div>
            )}
          </>
        )}
      </Drawer>

      {/* Delete Single Record Confirmation Modal */}
      <ConfirmModal
        visible={!!recordToDelete}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleteLoading && setRecordToDelete(null)}
        title={recordToDelete?.type === "registry" ? "Delete Rule Registry" : "Delete Evaluation Run"}
        message={`Are you sure you want to permanently delete "${
          recordToDelete?.type === "registry"
            ? recordToDelete?.record?.guideline_name
            : recordToDelete?.record?.tape_filename
        }"?`}
        confirmText="Yes, Delete"
        cancelText="Cancel"
        danger={true}
        loading={deleteLoading}
      />

      {/* Delete All Confirmation Modal */}
      <ConfirmModal
        visible={deleteAllModalOpen}
        onConfirm={handleConfirmDeleteAll}
        onCancel={() => !deleteLoading && setDeleteAllModalOpen(false)}
        title={activeTab === "rules" ? "Delete All Rule Registries" : "Delete All Evaluation Runs"}
        message={`Are you sure you want to permanently delete ALL ${
          activeTab === "rules" ? "guideline rule registries" : "loan tape evaluation runs"
        }? This action cannot be undone.`}
        confirmText="Yes, Delete All"
        cancelText="Cancel"
        danger={true}
        loading={deleteLoading}
      />
    </div>
  );
}
