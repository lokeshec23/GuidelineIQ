// src/pages/Ingest/IngestPage.jsx

import React, { useState, useEffect, useMemo } from "react";
import {
  Form,
  Select,
  Button,
  Input,
  Modal,
  Space,
  Spin,
  Upload,
  DatePicker,
  Progress,
  Tooltip,
} from "antd";
import {
  InboxOutlined,
  FileTextOutlined,
  LoadingOutlined,
  DeleteOutlined,
  CheckCircleFilled,
  AppstoreOutlined,
  PlusCircleOutlined,
  FileOutlined,
  InfoCircleOutlined,
  SearchOutlined,
  HistoryOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import "./IngestPage.css";
const CategoryInfoModal = React.lazy(() => import("../../components/CategoryInfoModal"));
import { useAuth } from "../../context/AuthContext";
import { ingestAPI, settingsAPI, promptsAPI, investorAPI, dscrAPI, guidelineTypeAPI } from "../../services/api";
const ExcelPreviewModal = React.lazy(() => import("../../components/ExcelPreviewModal"));
import { showToast, getErrorMessage } from "../../utils/toast";
import { IngestSkeleton } from "../../components/common/SkeletonLoader";
import { useNavigate } from "react-router-dom";
import {
  getUserCacheKey,
  getIngestMetaCache,
  setIngestMetaCache,
  invalidateDashboardCaches,
  dedupeRequest,
} from "../../utils/tabDataCache";

const { Dragger } = Upload;
const { Option } = Select;

const IngestPage = () => {
  const { user, isAdmin } = useAuth();
  const cacheUserKey = getUserCacheKey(user);
  const initialMeta = getIngestMetaCache(cacheUserKey);
  const [form] = Form.useForm();
  const navigate = useNavigate();

  // --- STATE ---
  const [files, setFiles] = useState([]);
  const [guidelineTypes, setGuidelineTypes] = useState(() => initialMeta?.guidelineTypes || []);
  const [selectedCategories, setSelectedCategories] = useState(() =>
    initialMeta?.guidelineTypes ? initialMeta.guidelineTypes.map((t) => t.name) : []
  );
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressMessage, setProgressMessage] = useState("");
  const [previewData] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [, setSupportedModels] = useState(
    () => initialMeta?.supportedModels || { openai: [], gemini: [] }
  );
  const [selectedProvider, setSelectedProvider] = useState(
    () => initialMeta?.settings?.default_model_provider || "openai"
  );
  const [investors, setInvestors] = useState(() => initialMeta?.investors || []);
  const [processingModalVisible, setProcessingModalVisible] = useState(false);
  const [previewModalVisible, setPreviewModalVisible] = useState(false);
  const [currentInvestor, setCurrentInvestor] = useState("");
  const [currentVersion, setCurrentVersion] = useState("");
  const [pageLoading, setPageLoading] = useState(() => !initialMeta?.supportedModels);

  // --- CATEGORY INFO MODAL STATE ---
  const [infoModalVisible, setInfoModalVisible] = useState(false);
  const [activeCategory, setActiveCategory] = useState("");
  const [categorySearch, setCategorySearch] = useState("");

  // Watch selected investor for readiness badge
  const watchedInvestorId = Form.useWatch("guideline_investor_id", form);

  useEffect(() => {
    fetchModelsAndSettings();
    fetchInvestors();
    fetchGuidelineTypes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchGuidelineTypes = async () => {
    try {
      const response = await dedupeRequest(`ingest_gtypes:${cacheUserKey}`, () =>
        guidelineTypeAPI.listTypes({ pageSize: 100 })
      );
      const types = response.data?.items || [];
      setGuidelineTypes(types);
      setIngestMetaCache(cacheUserKey, { guidelineTypes: types });
      const typeNames = types.map((t) => t.name);
      setSelectedCategories(typeNames);
      form.setFieldsValue({ guideline_type: typeNames });
    } catch (error) {
      console.error("Failed to fetch guideline types:", error);
    }
  };

  const fetchInvestors = async () => {
    try {
      const response = await dedupeRequest(`ingest_investors:${cacheUserKey}`, () =>
        investorAPI.listInvestors({ pageSize: 100 })
      );
      const items = response.data?.items || [];
      setInvestors(items);
      setIngestMetaCache(cacheUserKey, { investors: items });
    } catch (error) {
      console.error("Failed to fetch investors:", error);
    }
  };

  const fetchModelsAndSettings = async () => {
    try {
      const cachedMeta = getIngestMetaCache(cacheUserKey);
      if (!cachedMeta?.supportedModels) {
        setPageLoading(true);
      } else if (cachedMeta.settings?.default_model_provider && cachedMeta.settings?.default_model_name) {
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

  const handleCategoryInfoClick = (categoryName) => {
    setActiveCategory(categoryName);
    setInfoModalVisible(true);
  };

  // --- FILTERED CATEGORIES ---
  const filteredCategories = useMemo(() => {
    if (!categorySearch) return guidelineTypes;
    return guidelineTypes.filter((cat) =>
      cat.name.toLowerCase().includes(categorySearch.toLowerCase())
    );
  }, [guidelineTypes, categorySearch]);

  // --- FILE HANDLERS ---
  const handleFileChange = (info) => {
    const { fileList } = info;
    const actualFiles = fileList.map((f) => f.originFileObj || f);
    setFiles(actualFiles);
  };

  const handleRemoveFile = (fileToRemove) => {
    setFiles((prevFiles) => prevFiles.filter((f) => f !== fileToRemove));
  };

  const handleRemoveAllFiles = () => {
    setFiles([]);
  };

  const handleResetAll = () => {
    const currentModelProvider = form.getFieldValue("model_provider");
    const currentModelName = form.getFieldValue("model_name");
    const allTypeNames = guidelineTypes.map((t) => t.name);

    form.resetFields();
    setFiles([]);
    setCategorySearch("");
    setSelectedCategories(allTypeNames);
    form.setFieldsValue({
      guideline_type: allTypeNames,
      model_provider: currentModelProvider || "openai",
      model_name: currentModelName || "gpt-4o",
    });
  };

  // --- MAIN SUBMIT ---
  const handleSubmit = async (values) => {
    try {
      const investorIdForCheck = values.guideline_investor_id || "null";
      try {
        const paramsRes = await dscrAPI.listParameters(investorIdForCheck, { pageSize: 1000 });
        if (!paramsRes.data.items || paramsRes.data.items.length === 0) {
          showToast.error("Parameters are empty");
          return;
        }
      } catch (err) {
        console.error("Failed to validate parameters:", err);
        showToast.error("Failed to validate parameters");
        return;
      }

      setProcessing(true);
      setProgress(25);
      setProgressMessage("Starting ingestion...");
      setProcessingModalVisible(true);

      let systemPrompt = "";
      let userPrompt = "";

      const modelProvider = values.model_provider || selectedProvider || "openai";
      const modelName = values.model_name || form.getFieldValue("model_name") || "gpt-4o";

      try {
        const promptsRes = await promptsAPI.getUserPrompts();
        const modelPrompts =
          promptsRes.data.ingest_prompts[modelProvider] ||
          promptsRes.data.ingest_prompts.openai ||
          {};
        systemPrompt = modelPrompts.system_prompt || "";
        userPrompt = modelPrompts.user_prompt || "";
      } catch {
        console.warn("Could not fetch prompts from prompts API, using empty strings");
      }

      let investorLabel = "General";
      const selectedId = values.guideline_investor_id || "null";

      if (selectedId !== "null") {
        const inv = investors.find((i) => String(i.id) === String(selectedId));
        if (inv) investorLabel = inv.name;
      }

      const formData = new FormData();
      files.forEach((file) => {
        formData.append("files", file);
      });
      formData.append("investor", investorLabel);
      formData.append("investor_id", selectedId);
      formData.append("version", values.version || "");
      formData.append("model_provider", modelProvider);
      formData.append("model_name", modelName);

      if (values.effective_date) {
        formData.append("effective_date", values.effective_date.toISOString());
      }
      if (values.expiry_date) {
        formData.append("expiry_date", values.expiry_date.toISOString());
      }

      formData.append("system_prompt", systemPrompt);
      formData.append("user_prompt", userPrompt);

      if (values.page_range) formData.append("page_range", values.page_range);
      if (values.guideline_type && values.guideline_type.length > 0) {
        formData.append("guideline_type", values.guideline_type.join(","));
      }
      if (values.program_type) formData.append("program_type", values.program_type);

      const res = await ingestAPI.ingestGuideline(formData);
      const { session_id } = res.data;

      setSessionId(session_id);
      setCurrentInvestor(investorLabel);
      setCurrentVersion(values.version || "v1");

      const es = ingestAPI.createProgressStream(session_id);

      es.onmessage = async (event) => {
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

            showToast.success("Processing complete!");

            const currentModelProvider = form.getFieldValue("model_provider");
            const currentModelName = form.getFieldValue("model_name");
            const allTypeNames = guidelineTypes.map((t) => t.name);

            form.resetFields();
            setFiles([]);
            setSelectedCategories(allTypeNames);
            form.setFieldsValue({
              guideline_type: allTypeNames,
              ...(currentModelProvider && currentModelName
                ? { model_provider: currentModelProvider, model_name: currentModelName }
                : {}),
            });

            setTimeout(() => {
              navigate("/dashboard");
            }, 1500);
          } else if (data.status === "failed") {
            es.close();
            setProcessing(false);
            setProcessingModalVisible(false);
            showToast.error(data.error || "Processing failed");
          }
        } catch (parseError) {
          console.error("Error parsing progress data:", parseError);
        }
      };

      es.onerror = (error) => {
        console.error("SSE error:", error);
        es.close();
      };
    } catch (err) {
      console.error("Submission error:", err);
      setProcessing(false);
      setProcessingModalVisible(false);

      const errorMessage = getErrorMessage(err);

      if (errorMessage && errorMessage.includes("Duplicate ingestion")) {
        showToast.warning(errorMessage);
      } else {
        showToast.error(errorMessage);
      }
    }
  };

  const uploadProps = {
    name: "files",
    multiple: true,
    showUploadList: false,
    beforeUpload: () => false,
    onChange: handleFileChange,
    accept: ".pdf",
    fileList: files.map((f, idx) => ({
      uid: idx,
      name: f.name,
      status: "done",
      originFileObj: f,
    })),
  };

  const previewColumns = React.useMemo(() => {
    const firstTabKey = !Array.isArray(previewData) && previewData ? Object.keys(previewData)[0] : null;
    const dataForKeys = Array.isArray(previewData)
      ? previewData[0]
      : firstTabKey
        ? previewData[firstTabKey][0]
        : null;

    if (!dataForKeys) return null;

    const allKeys = Object.keys(dataForKeys);
    const hiddenColumns = [
      "Classification",
      "Notes",
      "_verification",
      "key",
      "PPE_Field_Type",
      "ppe_field_type",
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
      return {
        dataIndex: key,
        key: key,
        render: (text) => text || "-",
      };
    });
  }, [previewData]);

  if (pageLoading) {
    return <IngestSkeleton />;
  }

  const isReadyToExtract = Boolean(watchedInvestorId) && files.length > 0 && selectedCategories.length > 0;
  const visibleTypeNames = (categorySearch ? filteredCategories : guidelineTypes).map((t) => t.name);
  const allVisibleSelected =
    visibleTypeNames.length > 0 && visibleTypeNames.every((name) => selectedCategories.includes(name));

  return (
    <div className="ld-ingest-page">
      <Form
        form={form}
        onFinish={handleSubmit}
        layout="vertical"
        className="ld-ingest-form"
        initialValues={{
          guideline_type: Array.isArray(guidelineTypes) ? guidelineTypes.map((t) => t.name) : [],
        }}
      >
        {/* Hidden fields synced with state/settings */}
        <Form.Item name="guideline_type" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="model_provider" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="model_name" hidden>
          <Input />
        </Form.Item>

        <div className="ld-ingest-scroll-area">
          {/* 1. Top Page Header Row */}
          <div className="ld-ingest-header">
            <div>
              <h2 className="ld-font-jura text-[24px] font-bold leading-[30px] text-[var(--ld-gray-dark)] m-0">
                Ingest Guidelines
              </h2>
              <p className="ld-ingest-header__subtitle">
                Configure guideline parameters, select extraction schemas, and upload investor PDFs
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
            </div>
          </div>

          {/* 2. Section 1: Document Parameters */}
          <section className="ld-ingest-panel">
            <div className="ld-ingest-panel__header">
              <h3 className="ld-ingest-panel__title">
                <FileTextOutlined />
                <span>Document Parameters</span>
              </h3>
              {/* <span className={`ld-ingest-badge ${isReadyToExtract ? "ld-ingest-badge--ready" : ""}`}>
                {isReadyToExtract ? "Ready" : "Setup"}
              </span> */}
            </div>

            <div className="ld-ingest-panel__body">
              <div className="ld-ingest-params-grid">
                <Form.Item
                  name="guideline_investor_id"
                  label="Investor"
                  rules={[{ required: true, message: "Please select an investor" }]}
                >
                  <Select
                    className="w-full"
                    placeholder="Select investor..."
                    showSearch
                    optionFilterProp="label"
                    filterOption={(input, option) =>
                      String(option?.label ?? "").toLowerCase().includes(input.toLowerCase())
                    }
                    allowClear
                  >
                    {investors.map((inv) => (
                      <Option key={inv.id} value={inv.id} label={inv.name}>
                        <span className="flex items-center gap-2">
                          <span style={{ color: "#24a1dd", fontSize: 10 }}>●</span>
                          <span>{inv.name}</span>
                        </span>
                      </Option>
                    ))}
                  </Select>
                </Form.Item>

                <Form.Item name="version" label="Version">
                  <Input placeholder="e.g., V1, V2" />
                </Form.Item>

                <Form.Item name="program_type" label="Program Type">
                  <Input placeholder="e.g., Fixed, ARM" />
                </Form.Item>

                <Form.Item name="effective_date" label="Effective Date">
                  <DatePicker
                    placeholder="DD/MM/YYYY"
                    className="w-full"
                    format="DD/MM/YYYY"
                  />
                </Form.Item>

                <Form.Item name="expiry_date" label="Expiry Date">
                  <DatePicker
                    placeholder="DD/MM/YYYY"
                    className="w-full"
                    format="DD/MM/YYYY"
                  />
                </Form.Item>

                <div className="ld-ingest-page-range-field">
                  <Form.Item name="page_range" label="Page Range">
                    <Input placeholder="Optional (e.g., 1-5, 8)" />
                  </Form.Item>
                  <div className="ld-ingest-helper">
                    Leave blank to process all pages in the attached PDFs.
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Section 2: Guideline Types */}
          <section className="ld-ingest-panel">
            <div className="ld-ingest-panel__header ld-ingest-panel__header--light">
              <h3 className="ld-ingest-panel__title ld-ingest-panel__title--light">
                <AppstoreOutlined />
                <span>Guideline Types</span>
              </h3>
              <span className="ld-ingest-badge ld-ingest-badge--subtle">
                {selectedCategories.length} / {guidelineTypes.length} Selected
              </span>
            </div>

            <div className="ld-ingest-panel__body">
              <div className="ld-schema-toolbar">
                <Input
                  placeholder="Search guideline types..."
                  prefix={<SearchOutlined className="text-[rgba(48,48,48,0.55)]" />}
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                  allowClear
                  className="ld-schema-search"
                />

                <div className="flex items-center gap-2">
                  <Button
                    size="small"
                    type="default"
                    onClick={() => {
                      let next;
                      if (allVisibleSelected) {
                        next = selectedCategories.filter((name) => !visibleTypeNames.includes(name));
                      } else {
                        next = [...new Set([...selectedCategories, ...visibleTypeNames])];
                      }
                      setSelectedCategories(next);
                      form.setFieldsValue({ guideline_type: next });
                    }}
                  >
                    {allVisibleSelected ? "Deselect All" : "Select All"}
                  </Button>
                </div>
              </div>

              <div className="ld-schema-grid">
                {filteredCategories.length > 0 ? (
                  filteredCategories.map((cat) => {
                    const isActive = selectedCategories.includes(cat.name);
                    return (
                      <div
                        key={cat.id}
                        role="button"
                        tabIndex={0}
                        className={`ld-schema-chip ${isActive ? "ld-schema-chip--active" : ""}`}
                        onClick={() => {
                          const next = isActive
                            ? selectedCategories.filter((c) => c !== cat.name)
                            : [...selectedCategories, cat.name];
                          setSelectedCategories(next);
                          form.setFieldsValue({ guideline_type: next });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            const next = isActive
                              ? selectedCategories.filter((c) => c !== cat.name)
                              : [...selectedCategories, cat.name];
                            setSelectedCategories(next);
                            form.setFieldsValue({ guideline_type: next });
                          }
                        }}
                      >
                        <div className="ld-schema-chip__main">
                          <span className="ld-schema-chip__icon">
                            {isActive ? <CheckCircleFilled /> : <PlusCircleOutlined />}
                          </span>
                          <span className="ld-schema-chip__name">{cat.name}</span>
                        </div>

                        <Tooltip title="View configuration parameters">
                          <button
                            type="button"
                            className="ld-schema-chip__info"
                            aria-label={`View parameters for ${cat.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCategoryInfoClick(cat.name);
                            }}
                          >
                            <InfoCircleOutlined />
                          </button>
                        </Tooltip>
                      </div>
                    );
                  })
                ) : (
                  <div className="ld-schema-empty">
                    <InfoCircleOutlined style={{ fontSize: 18, color: "#24a1dd" }} />
                    <span>No guideline types matching "{categorySearch}"</span>
                    <Button size="small" type="link" onClick={() => setCategorySearch("")}>
                      Clear Search
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 4. Section 3: Attach Source PDFs */}
          <section className="ld-ingest-panel">
            <div className="ld-ingest-panel__header ld-ingest-panel__header--light">
              <h3 className="ld-ingest-panel__title ld-ingest-panel__title--light">
                <InboxOutlined />
                <span>Attach Source PDFs</span>
              </h3>
              <div className="flex items-center gap-2">
                <span className={`ld-ingest-badge ${files.length > 0 ? "ld-ingest-badge--ready" : "ld-ingest-badge--subtle"}`}>
                  {files.length} {files.length === 1 ? "file" : "files"}
                </span>
                {files.length > 0 && (
                  <Button size="small" danger onClick={handleRemoveAllFiles}>
                    Remove All
                  </Button>
                )}
              </div>
            </div>

            <div className="ld-ingest-panel__body">
              {files.length === 0 ? (
                <div className="ld-upload-dropzone">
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
                        Click or drag PDF guideline documents here
                      </p>
                      <p className="text-[12px] text-[var(--ld-gray-muted)] mt-1 mb-0">
                        Supports single or multiple PDF files
                      </p>
                    </div>
                  </Dragger>
                </div>
              ) : (
                <div className="ld-upload-filled">
                  <div className="ld-file-queue">
                    <div className="ld-file-queue__header">
                      <span>Document Name</span>
                      <span>Size</span>
                      <span className="text-right">Action</span>
                    </div>
                    {files.map((file, index) => (
                      <div key={`${file.name}-${index}`} className="ld-file-queue__row">
                        <div className="ld-file-queue__file">
                          <span className="ld-file-queue__icon">
                            <FileOutlined />
                          </span>
                          <span className="ld-file-queue__name" title={file.name}>
                            {file.name}
                          </span>
                        </div>
                        <span className="ld-file-queue__size">
                          {(file.size / 1024 / 1024).toFixed(2)} MB
                        </span>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            className="ld-action-link"
                            onClick={() => handleRemoveFile(file)}
                          >
                            <DeleteOutlined />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="ld-upload-dropzone">
                    <Dragger
                      {...uploadProps}
                      className="!border-none"
                      style={{ background: "transparent" }}
                    >
                      <div className="py-2.5">
                        <p className="text-[12px] font-semibold text-[var(--ld-primary)] m-0">
                          + Add more PDF documents
                        </p>
                      </div>
                    </Dragger>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* 5. Fixed Bottom Action Bar */}
        <div className="ld-ingest-footer-bar">
          <div className="ld-ingest-footer-bar__meta">
            {files.length === 0
              ? "Attach at least 1 PDF document to start extraction"
              : `${files.length} ${files.length === 1 ? "PDF" : "PDFs"} attached • ${selectedCategories.length} of ${guidelineTypes.length} schemas selected`}
          </div>

          <div className="ld-ingest-footer-bar__actions">
            <Button
              type="default"
              icon={<ReloadOutlined />}
              onClick={handleResetAll}
              disabled={processing}
            >
              Reset
            </Button>
            <Tooltip title={files.length === 0 ? "Attach at least 1 PDF to start extraction" : ""}>
              <Button
                type="primary"
                icon={<ThunderboltOutlined />}
                htmlType="submit"
                loading={processing}
                disabled={files.length === 0 || processing}
              >
                {processing ? "Processing..." : `Extract Guidelines${files.length > 0 ? ` (${files.length})` : ""}`}
              </Button>
            </Tooltip>
          </div>
        </div>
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
            <span className="ld-font-jura font-bold">Processing Guideline...</span>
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
          title="Extraction Results"
          data={previewData}
          columns={previewColumns}
          sessionId={sessionId}
          investor={currentInvestor}
          version={currentVersion}
          onDownload={(type) => {
            if (sessionId) {
              ingestAPI.downloadExcel(sessionId, type);
            }
          }}
        />
      </React.Suspense>

      {/* Category Info Modal */}
      <React.Suspense fallback={null}>
        <CategoryInfoModal
          visible={infoModalVisible}
          onClose={() => setInfoModalVisible(false)}
          categoryName={activeCategory}
          investorId={form.getFieldValue("guideline_investor_id")}
        />
      </React.Suspense>
    </div>
  );
};

export default IngestPage;
