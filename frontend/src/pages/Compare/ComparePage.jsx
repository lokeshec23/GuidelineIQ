import React, { useState, useEffect, useMemo, useRef, memo } from "react";
import {
  Form,
  Button,
  Progress,
  Modal,
  Upload,
  Space,
  Tag,
  Spin,
  Tooltip,
  Input,
} from "antd";
import {
  InboxOutlined,
  FileTextOutlined,
  DeleteOutlined,
  SwapOutlined,
  LoadingOutlined,
  CloudUploadOutlined,
  FileOutlined,
  HistoryOutlined,
  ReloadOutlined,
  CloseOutlined,
  CheckCircleFilled,
} from "@ant-design/icons";
import { Eye, FileText, Search } from "../../components/common/LucideIcons";
import "./ComparePage.css";
import { useAuth } from "../../context/AuthContext";
import { compareAPI, settingsAPI, promptsAPI, historyAPI, ingestAPI } from "../../services/api";
const ExcelPreviewModal = React.lazy(() => import("../../components/ExcelPreviewModal"));
import { showToast } from "../../utils/toast";
import { CompareSkeleton } from "../../components/common/SkeletonLoader";
import { useServerTable } from "../../hooks/useServerTable";
import RateLockTable from "../../components/RateLockTable/RateLockTable";
import { useNavigate } from "react-router-dom";
import {
  getUserCacheKey,
  getIngestMetaCache,
  setIngestMetaCache,
  invalidateDashboardCaches,
  dedupeRequest,
} from "../../utils/tabDataCache";

const { Dragger } = Upload;

const renderFileNames = (text) => {
  if (!text) return "-";
  const files =
    typeof text === "string"
      ? text
          .split(",")
          .map((f) => f.trim())
          .filter(Boolean)
      : [text];
  return (
    <Space size={[4, 4]} wrap style={{ display: "flex" }}>
      {files.map((file, idx) => (
        <Tag key={idx} className="ld-cmp-file-tag">
          <FileText size={11} />
          <span>{file}</span>
        </Tag>
      ))}
    </Space>
  );
};

const ComparePage = () => {
  const { user, isAdmin } = useAuth();
  const cacheUserKey = getUserCacheKey(user);
  const initialMeta = getIngestMetaCache(cacheUserKey);
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const searchInputRef = useRef(null);

  // Source Mode: "db" (Stored Guidelines) | "local" (Upload Local Excel Files)
  const [sourceMode, setSourceMode] = useState("db");
  const [activePill, setActivePill] = useState("all");

  // State
  const [files, setFiles] = useState([]);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMessage, setProgressMessage] = useState("");
  const [previewData, setPreviewData] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [, setSupportedModels] = useState(
    () => initialMeta?.supportedModels || { openai: [], gemini: [] }
  );
  const [selectedProvider, setSelectedProvider] = useState(
    () => initialMeta?.settings?.default_model_provider || "openai"
  );
  const [processingModalVisible, setProcessingModalVisible] = useState(false);
  const [previewModalVisible, setPreviewModalVisible] = useState(false);
  const [isComparePreview, setIsComparePreview] = useState(false);
  const [file1Display, setFile1Display] = useState(null);
  const [file2Display, setFile2Display] = useState(null);

  // DB Selection State
  const [selectedDbRecords, setSelectedDbRecords] = useState([]);
  const [pageLoading, setPageLoading] = useState(() => !initialMeta?.supportedModels);

  const {
    data: historyData,
    total: historyTotal,
    loading: loadingHistory,
    searchText,
    setSearchText,
    tableParams,
    handleTableChange,
    resetTable,
    paginationConfig,
    serverFilterOptions,
  } = useServerTable({
    fetchFn: historyAPI.getIngestHistory,
    defaultPageSize: 10,
    cacheName: "compare_ingest",
    cacheUserKey,
  });

  useEffect(() => {
    fetchModelsAndSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ctrl+F shortcut to focus search box (RateLock behavior)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (sourceMode === "db" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sourceMode]);

  const fetchModelsAndSettings = async () => {
    try {
      const cachedMeta = getIngestMetaCache(cacheUserKey);
      if (cachedMeta?.settings?.default_model_provider && cachedMeta?.settings?.default_model_name) {
        form.setFieldsValue({
          model_provider: cachedMeta.settings.default_model_provider,
          model_name: cachedMeta.settings.default_model_name,
        });
        setSelectedProvider(cachedMeta.settings.default_model_provider);
      }

      const modelsRes = await dedupeRequest(`ingest_models:${cacheUserKey}`, () =>
        settingsAPI.getSupportedModels()
      );
      setSupportedModels(modelsRes.data);
      setIngestMetaCache(cacheUserKey, { supportedModels: modelsRes.data });

      if (isAdmin) {
        try {
          const settingsRes = await dedupeRequest(`ingest_settings:${cacheUserKey}`, () =>
            settingsAPI.getSettings()
          );
          const settings = settingsRes.data;
          setIngestMetaCache(cacheUserKey, { settings });

          if (settings.default_model_provider && settings.default_model_name) {
            form.setFieldsValue({
              model_provider: settings.default_model_provider,
              model_name: settings.default_model_name,
            });
            setSelectedProvider(settings.default_model_provider);
            return;
          }
        } catch (settingsError) {
          console.warn("Failed to fetch settings:", settingsError);
        }
      }

      form.setFieldsValue({
        model_provider: "openai",
        model_name: "gpt-4o",
      });
      setSelectedProvider("openai");
    } catch (error) {
      console.error("Failed to fetch models:", error);
      setSupportedModels({
        openai: ["gpt-4o"],
        gemini: ["gemini-2.5-pro"],
      });
      form.setFieldsValue({
        model_provider: "openai",
        model_name: "gpt-4o",
      });
      setSelectedProvider("openai");
    } finally {
      setPageLoading(false);
    }
  };

  const handleFileChange = (info) => {
    const { status } = info.file;
    if (status !== "uploading") {
      const newFile = info.file.originFileObj || info.file;

      const isExcel = newFile.name.endsWith(".xlsx") || newFile.name.endsWith(".xls");
      if (!isExcel) {
        showToast.error("Please upload Excel files only (XLSX or XLS)");
        return;
      }

      if (files.length >= 2) {
        showToast.warning("You can only compare 2 files. Please remove one to add another.");
        return;
      }

      setFiles((prev) => [...prev, newFile]);
      showToast.success(`${newFile.name} added successfully`);
    }
  };

  const handleRemoveFile = (index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleClearAllFiles = () => {
    setFiles([]);
  };

  const handleSwapPair = () => {
    if (sourceMode === "db" && selectedDbRecords.length === 2) {
      setSelectedDbRecords(([a, b]) => [b, a]);
    } else if (sourceMode === "local" && files.length === 2) {
      setFiles(([a, b]) => [b, a]);
    }
  };

  // --- DB Selection Logic ---
  const handleDbSelectionChange = (selectedRowKeys, selectedRows) => {
    if (selectedRowKeys.length > 2) {
      showToast.warning("You can only select 2 guidelines to compare.");
      return;
    }

    // Preserve rows selected across pages by merging previously kept records with newly visible rows
    const rowMap = new Map();
    selectedDbRecords.forEach((r) => rowMap.set(r.id, r));
    selectedRows.forEach((r) => {
      if (r && r.id) rowMap.set(r.id, r);
    });

    const ordered = selectedRowKeys.map((k) => rowMap.get(k)).filter(Boolean);
    setSelectedDbRecords(ordered);
  };

  const handleRemoveSelectedRecord = (id) => {
    setSelectedDbRecords((prev) => prev.filter((r) => r.id !== id));
  };

  const handlePillFilter = (pillKey, query) => {
    setActivePill(pillKey);
    setSearchText(query);
  };

  const handleResetAll = () => {
    const currentModelProvider = form.getFieldValue("model_provider");
    const currentModelName = form.getFieldValue("model_name");
    form.resetFields();
    form.setFieldsValue({
      model_provider: currentModelProvider || "openai",
      model_name: currentModelName || "gpt-4o",
    });
    setSelectedDbRecords([]);
    setFiles([]);
    setActivePill("all");
    resetTable();
  };

  // --- Comparison Logic ---
  const startComparison = async (values, isFromDb = false) => {
    try {
      setProcessing(true);
      setProgress(25);
      setProgressMessage("Starting comparison...");
      setProcessingModalVisible(true);

      let systemPrompt = "";
      let userPrompt = "";

      const modelProvider = values.model_provider || selectedProvider || "openai";
      const modelName = values.model_name || form.getFieldValue("model_name") || "gpt-4o";

      try {
        const promptsRes = await promptsAPI.getUserPrompts();
        const modelPrompts =
          promptsRes.data.compare_prompts[modelProvider] ||
          promptsRes.data.compare_prompts.openai ||
          {};
        systemPrompt = modelPrompts.system_prompt || "";
        userPrompt = modelPrompts.user_prompt || "";
      } catch {
        console.warn("Could not fetch prompts from prompts API");
      }

      let res;
      if (isFromDb) {
        const payload = {
          ingest_ids: selectedDbRecords.map((r) => r.id),
          model_provider: modelProvider,
          model_name: modelName,
          system_prompt: systemPrompt,
          user_prompt: userPrompt,
          investor: values.investor || "General",
          version: values.version || "",
        };
        res = await compareAPI.compareFromDB(payload);
      } else {
        if (files.length < 2) {
          setProcessing(false);
          setProcessingModalVisible(false);
          return showToast.error("Please upload exactly 2 files to compare");
        }

        const fd = new FormData();
        fd.append("file1", files[0]);
        fd.append("file2", files[1]);
        fd.append("model_provider", modelProvider);
        fd.append("model_name", modelName);
        fd.append("system_prompt", systemPrompt);
        fd.append("user_prompt", userPrompt);
        fd.append("investor", values.investor || "General");
        fd.append("version", values.version || "");

        res = await compareAPI.compareGuidelines(fd);
      }

      const { session_id } = res.data;
      setSessionId(session_id);

      const es = compareAPI.createProgressStream(session_id);

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          const serverProgress = data.progress || 0;
          const displayProgress = Math.max(25, 25 + serverProgress * 0.75);
          setProgress(displayProgress);
          setProgressMessage(data.message || "Processing...");

          if (data.status === "completed" || data.progress >= 100) {
            es.close();
            invalidateDashboardCaches();
            setProcessing(false);
            setProcessingModalVisible(false);

            const currentModelProvider = form.getFieldValue("model_provider");
            const currentModelName = form.getFieldValue("model_name");
            form.resetFields();
            form.setFieldsValue({
              model_provider: currentModelProvider || "openai",
              model_name: currentModelName || "gpt-4o",
            });
            setFiles([]);
            setSelectedDbRecords([]);

            setTimeout(() => {
              loadPreview(session_id);
            }, 500);

            showToast.success("Comparison complete!");
          } else if (data.status === "failed") {
            es.close();
            setProcessing(false);
            setProcessingModalVisible(false);
            showToast.error(data.error || "Comparison failed");
          }
        } catch (parseError) {
          console.error("Error parsing progress data:", parseError);
        }
      };

      es.onerror = (error) => {
        console.error("SSE error:", error);
        es.close();
        setProcessing(false);
        setProcessingModalVisible(false);
        showToast.error("Connection error. Please try again.");
      };
    } catch (err) {
      console.error("Submission error:", err);
      setProcessing(false);
      setProcessingModalVisible(false);
    }
  };

  const handlePrimaryCompare = async () => {
    const isFromDb = sourceMode === "db";
    if (isFromDb && selectedDbRecords.length !== 2) {
      showToast.error("Please select exactly 2 stored guidelines to compare.");
      return;
    }
    if (!isFromDb && files.length !== 2) {
      showToast.error("Please upload exactly 2 Excel files to compare.");
      return;
    }

    try {
      const values = await form.validateFields();
      await startComparison(values, isFromDb);
    } catch {
      // Inline validation message shown on Investor field
    }
  };

  const handleSubmit = (values) => {
    startComparison(values, sourceMode === "db");
  };

  const loadPreview = async (sid) => {
    try {
      setIsComparePreview(true);
      const res = await compareAPI.getPreview(sid);
      const responseData = res.data;

      let previewDataArray = [];
      if (responseData && typeof responseData === "object" && "data" in responseData) {
        previewDataArray = responseData.data;
        if (responseData.file1_name) setFile1Display(responseData.file1_name.replace(/\.xlsx?$/, ""));
        if (responseData.file2_name) setFile2Display(responseData.file2_name.replace(/\.xlsx?$/, ""));
      } else {
        previewDataArray = responseData;
        setFile1Display(null);
        setFile2Display(null);
      }

      if (previewDataArray?.length > 0) {
        setPreviewData(previewDataArray);
        setPreviewModalVisible(true);
      } else {
        setPreviewData([{ key: 1, content: "No structured comparison found" }]);
        setPreviewModalVisible(true);
      }
    } catch {
      // Toast is handled by API interceptor
    }
  };

  const handleViewDetails = React.useCallback(async (record) => {
    try {
      setIsComparePreview(false);

      const res = await ingestAPI.getPreview(record.id);
      const responseData = res.data;
      let previewDataArray;
      let historyId = null;

      if (responseData && typeof responseData === "object" && "data" in responseData) {
        previewDataArray = responseData.data;
        historyId = responseData.history_id || record.id;
      } else {
        previewDataArray = responseData;
        historyId = record.id;
      }

      setSessionId(historyId);
      setPreviewData(previewDataArray || []);
      setPreviewModalVisible(true);

      if (!previewDataArray || previewDataArray.length === 0) {
        showToast.info("No structured preview data found for this file");
      }
    } catch (error) {
      console.error("Failed to load details:", error);
    }
  }, []);

  const uploadProps = {
    name: "file",
    multiple: false,
    showUploadList: false,
    beforeUpload: () => false,
    onChange: handleFileChange,
    accept: ".xlsx,.xls",
  };

  const previewColumns = React.useMemo(() => {
    if (!previewData || previewData.length === 0) return null;

    const allKeys = Object.keys(previewData[0]);
    const hiddenColumns = [
      "Classification",
      "Notes",
      "_verification",
      "key",
      "PPE_Field_Type",
      "ppe_field_type",
      "verification",
      "s_no",
      "sno",
      "S.No",
      "s.no",
    ];

    const visibleKeys = allKeys.filter((key) => !hiddenColumns.includes(key));

    return visibleKeys.map((key) => {
      if (key.toLowerCase() === "hard_soft_classification") {
        return {
          title: "PPE FIELD TYPE",
          dataIndex: key,
          key: key,
        };
      }

      if (isComparePreview) {
        if (key === "guideline_1" && file1Display) {
          return { title: file1Display, dataIndex: key, key: key };
        }
        if (key === "guideline_2" && file2Display) {
          return { title: file2Display, dataIndex: key, key: key };
        }
      }

      return {
        dataIndex: key,
        key: key,
        render: (text) => text || " - ",
      };
    });
  }, [previewData, isComparePreview, file1Display, file2Display]);

  if (pageLoading) {
    return <CompareSkeleton />;
  }

  const activeCount = sourceMode === "db" ? selectedDbRecords.length : files.length;
  const isPairReady = activeCount === 2;

  const slot1Label =
    sourceMode === "db"
      ? selectedDbRecords[0]
        ? `${selectedDbRecords[0].investor || "General"} • ${selectedDbRecords[0].uploadedFile || selectedDbRecords[0].extractedFile || "Record 1"}`
        : null
      : files[0]?.name || null;

  const slot2Label =
    sourceMode === "db"
      ? selectedDbRecords[1]
        ? `${selectedDbRecords[1].investor || "General"} • ${selectedDbRecords[1].uploadedFile || selectedDbRecords[1].extractedFile || "Record 2"}`
        : null
      : files[1]?.name || null;

  return (
    <div className="ld-compare-page">
      <Form form={form} onFinish={handleSubmit} layout="vertical" className="w-full flex flex-col gap-3.5">
        {/* Hidden model fields */}
        <Form.Item name="model_provider" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="model_name" hidden>
          <Input />
        </Form.Item>

        {/* 1. Top Page Header Row (RateLock Loan Product Search style) */}
        <div className="ld-compare-header">
          <div>
            <h2 className="ld-font-jura text-[24px] font-bold leading-[30px] text-[var(--ld-gray-dark)] m-0">
              Compare Guidelines
            </h2>
            <p className="ld-compare-header__subtitle">
              Compare stored guideline extractions or local Excel files side by side
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="default"
              icon={<HistoryOutlined />}
              onClick={() => navigate("/dashboard")}
            >
              View History
            </Button>
            <Button
              type="default"
              icon={<ReloadOutlined />}
              onClick={handleResetAll}
              disabled={processing}
            >
              Reset
            </Button>
            <Tooltip title={!isPairReady ? "Select or upload 2 guidelines to compare" : ""}>
              <Button
                type="primary"
                icon={<SwapOutlined />}
                onClick={handlePrimaryCompare}
                loading={processing}
                disabled={!isPairReady || processing}
              >
                {processing ? "Comparing..." : `Compare Selected Pair (${activeCount}/2)`}
              </Button>
            </Tooltip>
          </div>
        </div>

        {/* 2. Compact Context & Source Mode Panel (RateLock Scenario Bar) */}
        <section className="ld-compare-panel">
          <div className="ld-compare-panel__header">
            <h3 className="ld-compare-panel__title">
              <FileTextOutlined />
              <span>Comparison Context & Source</span>
            </h3>
            <span className={`ld-cmp-badge ${isPairReady ? "ld-cmp-badge--ready" : ""}`}>
              {isPairReady ? "Ready (2 / 2)" : `${activeCount} / 2 Selected`}
            </span>
          </div>

          <div className="ld-compare-panel__body">
            <div className="ld-compare-criteria-grid">
              <Form.Item
                name="investor"
                label="Investor"
                rules={[{ required: true, message: "Please enter investor name" }]}
              >
                <Input placeholder="Enter investor name..." allowClear />
              </Form.Item>

              <Form.Item name="version" label="Version">
                <Input placeholder="e.g., V1, V2" allowClear />
              </Form.Item>

              <div className="ld-mode-switch-wrap">
                <span className="ld-mode-switch-label">Comparison Source</span>
                <div className="ld-mode-switch" role="tablist" aria-label="Comparison source">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === "db"}
                    className={`ld-mode-switch__btn ${sourceMode === "db" ? "ld-mode-switch__btn--active" : ""}`}
                    onClick={() => setSourceMode("db")}
                  >
                    <CloudUploadOutlined />
                    <span>Stored Guidelines</span>
                    <span className="ld-mode-switch__count">{selectedDbRecords.length}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === "local"}
                    className={`ld-mode-switch__btn ${sourceMode === "local" ? "ld-mode-switch__btn--active" : ""}`}
                    onClick={() => setSourceMode("local")}
                  >
                    <InboxOutlined />
                    <span>Local Excel Files</span>
                    <span className="ld-mode-switch__count">{files.length}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Active Selected Pair Strip */}
            <div className="ld-pair-strip">
              <div className={`ld-pair-slot ${slot1Label ? "ld-pair-slot--filled" : ""}`}>
                <span className="ld-pair-slot__tag">File 1</span>
                {slot1Label ? (
                  <>
                    <span className="ld-pair-slot__name" title={slot1Label}>
                      {slot1Label}
                    </span>
                    <button
                      type="button"
                      className="ld-pair-slot__remove"
                      title="Remove Guideline 1"
                      onClick={() =>
                        sourceMode === "db"
                          ? handleRemoveSelectedRecord(selectedDbRecords[0].id)
                          : handleRemoveFile(0)
                      }
                    >
                      <CloseOutlined style={{ fontSize: 11 }} />
                    </button>
                  </>
                ) : (
                  <span className="ld-pair-slot__placeholder">
                    {sourceMode === "db"
                      ? "Select first guideline from the table below..."
                      : "Upload first Excel file below..."}
                  </span>
                )}
              </div>

              <Tooltip title="Swap File 1 & File 2 order">
                <Button
                  size="small"
                  type="default"
                  icon={<SwapOutlined />}
                  disabled={!isPairReady}
                  onClick={handleSwapPair}
                />
              </Tooltip>

              <div className={`ld-pair-slot ${slot2Label ? "ld-pair-slot--filled" : ""}`}>
                <span className="ld-pair-slot__tag">File 2</span>
                {slot2Label ? (
                  <>
                    <span className="ld-pair-slot__name" title={slot2Label}>
                      {slot2Label}
                    </span>
                    <button
                      type="button"
                      className="ld-pair-slot__remove"
                      title="Remove Guideline 2"
                      onClick={() =>
                        sourceMode === "db"
                          ? handleRemoveSelectedRecord(selectedDbRecords[1].id)
                          : handleRemoveFile(1)
                      }
                    >
                      <CloseOutlined style={{ fontSize: 11 }} />
                    </button>
                  </>
                ) : (
                  <span className="ld-pair-slot__placeholder">
                    {sourceMode === "db"
                      ? "Select second guideline from the table below..."
                      : "Upload second Excel file below..."}
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Main Comparison Source Workspace */}
        {sourceMode === "db" ? (
          <div className="flex flex-col gap-3">
            {/* Filter Pills & Search Toolbar (matches DashboardPage) */}
            <div className="ld-cmp-toolbar">
              <div className="ld-cmp-pills">
                <h3 className="ld-font-jura text-[16px] font-bold text-[var(--ld-gray-dark)] m-0 mr-2">
                  Stored Guidelines
                </h3>
                <button
                  type="button"
                  onClick={() => handlePillFilter("all", "")}
                  className={`ld-cmp-pill ${activePill === "all" ? "ld-cmp-pill--active" : ""}`}
                  style={{ borderColor: activePill === "all" ? "#1a729d" : "#24a1dd" }}
                >
                  <span>All</span>
                  <span
                    className="ld-cmp-pill__badge"
                    style={{ background: activePill === "all" ? "#1a729d" : "#24a1dd" }}
                  >
                    {historyTotal}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePillFilter("fulldoc", "fulldoc")}
                  className={`ld-cmp-pill ${activePill === "fulldoc" ? "ld-cmp-pill--active" : ""}`}
                  style={{ borderColor: "#0f766e" }}
                >
                  <span>Full Doc</span>
                  <span className="ld-cmp-pill__badge" style={{ background: "#0f766e" }}>
                    Filter
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePillFilter("dscr", "dscr")}
                  className={`ld-cmp-pill ${activePill === "dscr" ? "ld-cmp-pill--active" : ""}`}
                  style={{ borderColor: "#2563eb" }}
                >
                  <span>DSCR</span>
                  <span className="ld-cmp-pill__badge" style={{ background: "#2563eb" }}>
                    Filter
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePillFilter("altdoc", "altdoc")}
                  className={`ld-cmp-pill ${activePill === "altdoc" ? "ld-cmp-pill--active" : ""}`}
                  style={{ borderColor: "#ca8a04" }}
                >
                  <span>Alt Doc</span>
                  <span className="ld-cmp-pill__badge" style={{ background: "#ca8a04" }}>
                    Filter
                  </span>
                </button>

                {selectedDbRecords.length > 0 && (
                  <Button
                    size="small"
                    type="default"
                    onClick={() => setSelectedDbRecords([])}
                  >
                    Clear Selection ({selectedDbRecords.length})
                  </Button>
                )}
              </div>

              <Input
                ref={searchInputRef}
                placeholder="Search... (Ctrl+F)"
                prefix={<Search size={14} className="text-[var(--ld-gray-muted)]" />}
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  if (!e.target.value) setActivePill("all");
                }}
                allowClear
                className="ld-cmp-search-box"
              />
            </div>

            <OptimizedTable
              dataSource={historyData}
              loading={loadingHistory}
              paginationConfig={paginationConfig}
              current={tableParams.pagination.current}
              pageSize={tableParams.pagination.pageSize}
              onChange={handleTableChange}
              externalFilters={tableParams.filters}
              serverFilterOptions={serverFilterOptions}
              selectedDbRecords={selectedDbRecords}
              onSelectionChange={handleDbSelectionChange}
              onViewDetails={handleViewDetails}
            />
          </div>
        ) : (
          <section className="ld-compare-panel">
            <div className="ld-compare-panel__header ld-compare-panel__header--light">
              <h3 className="ld-compare-panel__title ld-compare-panel__title--light">
                <InboxOutlined />
                <span>Upload Local Excel Files</span>
              </h3>
              <div className="flex items-center gap-2">
                <span className={`ld-cmp-badge ${files.length === 2 ? "ld-cmp-badge--ready" : "ld-cmp-badge--subtle"}`}>
                  {files.length} / 2 files
                </span>
                {files.length > 0 && (
                  <Button size="small" danger onClick={handleClearAllFiles}>
                    Clear Files
                  </Button>
                )}
              </div>
            </div>

            <div className="ld-compare-panel__body flex flex-col gap-3.5">
              {files.length < 2 ? (
                <div className="ld-cmp-upload-zone">
                  <Dragger
                    {...uploadProps}
                    className="!border-none"
                    style={{ background: "transparent" }}
                  >
                    <div className="py-7 px-4">
                      <p className="ant-upload-drag-icon mb-2">
                        <InboxOutlined style={{ fontSize: "34px", color: "#24a1dd" }} />
                      </p>
                      <p className="text-[14px] font-semibold text-[var(--ld-gray-dark)] m-0">
                        Click or drag Excel files (.xlsx / .xls) to compare
                      </p>
                      <p className="text-[12px] text-[var(--ld-gray-muted)] mt-1 mb-0">
                        {files.length === 0
                          ? "Select 2 Excel guideline workbooks (File 1 and File 2)"
                          : "1 of 2 files added — select 1 more Excel file"}
                      </p>
                    </div>
                  </Dragger>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 bg-[var(--ld-green-bg)] border border-[var(--ld-green-border)] rounded-[6px] px-4 py-2.5">
                  <span className="inline-flex items-center gap-2 text-[12px] font-semibold text-[var(--ld-green)]">
                    <CheckCircleFilled />
                    <span>Both Excel files are attached and ready to compare</span>
                  </span>
                  <Button
                    type="primary"
                    icon={<SwapOutlined />}
                    onClick={handlePrimaryCompare}
                    loading={processing}
                  >
                    {processing ? "Processing..." : "Compare Selected Pair"}
                  </Button>
                </div>
              )}

              {files.length > 0 && (
                <div className="ld-cmp-files-grid">
                  {files.map((f, index) => (
                    <div key={`${f.name}-${index}`} className="ld-cmp-file-card">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="ld-cmp-file-card__icon">
                          <FileOutlined />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="ld-pair-slot__tag">File {index + 1}</span>
                            <p className="text-[13px] font-semibold text-[var(--ld-gray-dark)] truncate m-0" title={f.name}>
                              {f.name}
                            </p>
                          </div>
                          <p className="text-[11px] text-[var(--ld-gray-muted)] m-0 mt-0.5">
                            {(f.size / 1024 / 1024).toFixed(2)} MB
                          </p>
                        </div>
                      </div>
                      <Button
                        danger
                        type="text"
                        icon={<DeleteOutlined />}
                        onClick={() => handleRemoveFile(index)}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </Form>

      {/* Processing Modal */}
      <Modal
        open={processingModalVisible}
        footer={null}
        closable={false}
        centered
        title={
          <div className="flex items-center gap-2">
            <LoadingOutlined style={{ color: "#24a1dd" }} />
            <span className="ld-font-jura font-bold">Processing Comparison...</span>
          </div>
        }
      >
        <div className="py-6">
          <Progress
            percent={Math.round(progress)}
            status={progress >= 100 ? "success" : "active"}
            strokeColor={{
              "0%": "#24a1dd",
              "100%": "#16a34a",
            }}
          />
          <p className="mt-4 text-[var(--ld-gray)] text-center m-0">{progressMessage}</p>
        </div>
      </Modal>

      {/* Preview Modal */}
      <React.Suspense
        fallback={
          <Modal open={previewModalVisible} footer={null} closable={false} centered>
            <div className="p-10 text-center">
              <Spin size="large" tip="Loading preview..." />
            </div>
          </Modal>
        }
      >
        <ExcelPreviewModal
          visible={previewModalVisible}
          onClose={() => setPreviewModalVisible(false)}
          title={isComparePreview ? "Comparison Results" : "Extraction Results"}
          data={previewData}
          columns={previewColumns}
          onDownload={() => {
            if (isComparePreview) {
              compareAPI.downloadExcel(sessionId);
            } else {
              ingestAPI.downloadExcel(sessionId);
            }
          }}
          sessionId={sessionId}
          isComparisonMode={isComparePreview}
        />
      </React.Suspense>
    </div>
  );
};

// Memoized RateLockTable for Stored Guidelines selection
const OptimizedTable = memo(
  ({
    loading,
    dataSource,
    paginationConfig,
    current,
    pageSize,
    onChange,
    externalFilters,
    serverFilterOptions,
    selectedDbRecords,
    onSelectionChange,
    onViewDetails,
  }) => {
    const historyColumns = useMemo(
      () => [
        {
          title: "S.no",
          key: "sno",
          width: 70,
          render: (_, __, index) => (current - 1) * pageSize + index + 1,
        },
        {
          title: "Investor",
          dataIndex: "investor",
          key: "investor",
          width: 160,
          sorter: true,
          render: (text) => text || " - ",
        },
        {
          title: "Version",
          dataIndex: "version",
          key: "version",
          width: 100,
          align: "center",
          sorter: true,
          render: (text) => (text ? text.split("_")[0] : " - "),
        },
        {
          title: "Guideline Type",
          dataIndex: "guideline_type",
          key: "guideline_type",
          width: 140,
          sorter: true,
          filterOptions: ["Full Doc", "DSCR", "Alt Doc"],
          render: renderFileNames,
        },
        {
          title: "File Name",
          dataIndex: "uploadedFile",
          key: "uploadedFile",
          sorter: true,
          render: renderFileNames,
        },
        {
          title: "Date",
          dataIndex: "created_at",
          key: "created_at",
          width: 170,
          sorter: true,
          render: (date) =>
            date
              ? new Date(date).toLocaleString("en-GB", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "-",
        },
        {
          title: "Action",
          key: "actions",
          width: 90,
          fixed: "right",
          render: (_, record) => (
            <Tooltip title="Preview Extracted Rules">
              <button
                type="button"
                onClick={() => onViewDetails(record)}
                className="ld-cmp-action-link"
              >
                <Eye size={13} />
                <span>View</span>
              </button>
            </Tooltip>
          ),
        },
      ],
      [current, pageSize, onViewDetails]
    );

    return (
      <RateLockTable
        tableId="compare_history"
        loading={loading}
        dataSource={dataSource}
        columns={historyColumns}
        rowKey="id"
        rowSelection={{
          type: "checkbox",
          preserveSelectedRowKeys: true,
          selectedRowKeys: selectedDbRecords.map((r) => r.id),
          onChange: (keys, rows) => onSelectionChange(keys, rows),
          getCheckboxProps: (record) => ({
            disabled:
              selectedDbRecords.length >= 2 && !selectedDbRecords.find((r) => r.id === record.id),
          }),
        }}
        pagination={paginationConfig}
        onChange={onChange}
        externalFilters={externalFilters}
        serverFilterOptions={serverFilterOptions}
        scroll={{ x: "max-content", y: "calc(100vh - 440px)" }}
        className="history-selection-table"
        size="middle"
      />
    );
  }
);

export default ComparePage;
