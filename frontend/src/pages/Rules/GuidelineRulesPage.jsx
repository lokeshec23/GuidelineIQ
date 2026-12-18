import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Upload,
} from "antd";
import {
  CheckCircle2,
  Download,
  FileSearch,
  FileText,
  Layers,
  Plus,
  Shield,
  Trash2,
} from "../../components/common/LucideIcons";
import { rulesAPI, historyAPI } from "../../services/api";
import { showToast, getErrorMessage } from "../../utils/toast";
import LoanList from "../../components/Rules/LoanList";
import "./GuidelineRulesPage.css";

const REVIEW_TAG_COLORS = {
  draft: "gold",
  checked: "blue",
  signed_off: "green",
  poc_unreviewed: "default",
};

function triggerBlobDownload(blobData, filename) {
  const url = window.URL.createObjectURL(new Blob([blobData]));
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export default function GuidelineRulesPage() {
  const [activeTab, setActiveTab] = useState("rules");

  // Registries & Extraction state
  const [registries, setRegistries] = useState([]);
  const [selectedRid, setSelectedRid] = useState(null);
  const [registryDetail, setRegistryDetail] = useState(null);
  const [loadingRegistry, setLoadingRegistry] = useState(false);

  // Extraction form
  const [ingestList, setIngestList] = useState([]);
  const [extractMode, setExtractMode] = useState("pdf"); // "pdf" | "ingest"
  const [selectedIngestId, setSelectedIngestId] = useState(null);
  const [pdfFile, setPdfFile] = useState(null);
  const [guidelineName, setGuidelineName] = useState("");
  const [versionLabel, setVersionLabel] = useState("v1.0");
  const [lender, setLender] = useState("");
  const [extracting, setExtracting] = useState(false);

  // Rule filtering, pagination & Maker-Checker edit modal
  const [ruleSearch, setRuleSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [tablePagination, setTablePagination] = useState({
    rules: { current: 1, pageSize: 15 },
    docs: { current: 1, pageSize: 20 },
    elements: { current: 1, pageSize: 20 },
    rejected: { current: 1, pageSize: 20 },
  });
  const [editingRule, setEditingRule] = useState(null);
  const [editForm] = Form.useForm();
  const [savingRule, setSavingRule] = useState(false);
  const [deletingRegistry, setDeletingRegistry] = useState(false);
  const [deletingAllRegistries, setDeletingAllRegistries] = useState(false);
  const [seedingRules, setSeedingRules] = useState(false);
  const [registryToDelete, setRegistryToDelete] = useState(null);
  const [registryDropdownOpen, setRegistryDropdownOpen] = useState(false);

  // Tape run & Loan List state
  const [tapeFile, setTapeFile] = useState(null);
  const [runningTape, setRunningTape] = useState(false);
  const [tapeError, setTapeError] = useState(null);
  const [runsList, setRunsList] = useState([]);
  const [activeRun, setActiveRun] = useState(null); // { run_id, registry_id, tape_filename, summary, loans }

  const loadRegistries = useCallback(async () => {
    try {
      const res = await rulesAPI.listRegistries();
      const items = res.data || [];
      setRegistries(items);
      if (items.length > 0 && !selectedRid) {
        setSelectedRid(items[0].id);
      }
    } catch (err) {
      showToast.error(getErrorMessage(err));
    }
  }, [selectedRid]);

  const loadRegistryDetail = useCallback(async (rid) => {
    if (!rid) return;
    setLoadingRegistry(true);
    try {
      const res = await rulesAPI.getRegistry(rid);
      setRegistryDetail(res.data);
    } catch (err) {
      showToast.error(getErrorMessage(err));
    } finally {
      setLoadingRegistry(false);
    }
  }, []);

  const loadRuns = useCallback(async () => {
    try {
      const res = await rulesAPI.listRuns();
      setRunsList(res.data || []);
    } catch {
      // Non-critical
    }
  }, []);

  const loadIngestHistory = useCallback(async () => {
    try {
      const res = await historyAPI.getIngestHistory({ page: 1, page_size: 50 });
      setIngestList(res.data?.items || []);
    } catch {
      // Non-critical
    }
  }, []);

  useEffect(() => {
    loadRegistries();
    loadRuns();
    loadIngestHistory();
  }, [loadRegistries, loadRuns, loadIngestHistory]);

  useEffect(() => {
    setTablePagination((prev) => ({
      rules: { ...prev.rules, current: 1 },
      docs: { ...prev.docs, current: 1 },
      elements: { ...prev.elements, current: 1 },
      rejected: { ...prev.rejected, current: 1 },
    }));
    if (selectedRid) {
      loadRegistryDetail(selectedRid);
    }
  }, [selectedRid, loadRegistryDetail]);

  const handleExtractRules = async () => {
    const formData = new FormData();
    if (extractMode === "pdf") {
      if (!pdfFile) {
        showToast.error("Please select a guideline PDF file.");
        return;
      }
      formData.append("file", pdfFile);
      if (guidelineName.trim()) formData.append("guideline_name", guidelineName.trim());
      if (versionLabel.trim()) formData.append("version_label", versionLabel.trim());
      if (lender.trim()) formData.append("lender", lender.trim());
    } else {
      if (!selectedIngestId) {
        showToast.error("Please select an ingested guideline.");
        return;
      }
      formData.append("ingest_id", selectedIngestId);
    }

    setExtracting(true);
    try {
      const res = await rulesAPI.extractRules(formData);
      const data = res.data;
      showToast.success(
        `Extracted ${data.registry?.rules?.length || 0} rules (${data.rejected?.length || 0} rejected).`
      );
      setRegistryDetail(data);
      setSelectedRid(data.registry_id);
      setPdfFile(null);
      await loadRegistries();
    } catch (err) {
      showToast.error(getErrorMessage(err));
    } finally {
      setExtracting(false);
    }
  };

  const handleAdvanceRule = async (ruleId) => {
    if (!selectedRid) return;
    try {
      const res = await rulesAPI.advanceRule(selectedRid, ruleId);
      showToast.success(`Rule ${ruleId} moved to ${res.data.review_status}`);
      await loadRegistryDetail(selectedRid);
      await loadRegistries();
    } catch (err) {
      showToast.error(getErrorMessage(err));
    }
  };

  const openEditModal = (rule) => {
    setEditingRule(rule);
    editForm.setFieldsValue({
      title: rule.title || "",
      human_readable: rule.human_readable || "",
      applies_to: rule.applies_to || "",
      threshold: rule.threshold || "",
      if_it_fails: rule.if_it_fails || "",
      category: rule.category || "",
      not_testable_reason: rule.not_testable_reason || "",
      machine_json: rule.machine ? JSON.stringify(rule.machine, null, 2) : "",
    });
  };

  const handleSaveRuleEdit = async () => {
    if (!editingRule || !selectedRid) return;
    setSavingRule(true);
    try {
      const values = await editForm.validateFields();
      const { machine_json, ...rest } = values;
      const payload = { ...rest };
      if (machine_json && machine_json.trim()) {
        try {
          const parsed = JSON.parse(machine_json);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            showToast.error("Machine Rule JSON must be a JSON object.");
            setSavingRule(false);
            return;
          }
          payload.machine = parsed;
        } catch (jsonErr) {
          showToast.error(`Invalid Machine Rule JSON: ${jsonErr.message}`);
          setSavingRule(false);
          return;
        }
      }
      await rulesAPI.editRule(selectedRid, editingRule.id, payload);
      showToast.success(`Rule ${editingRule.id} updated (reset to draft).`);
      setEditingRule(null);
      await loadRegistryDetail(selectedRid);
      await loadRegistries();
    } catch (err) {
      showToast.error(getErrorMessage(err));
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (ruleId) => {
    if (!selectedRid) return;
    try {
      await rulesAPI.deleteRule(selectedRid, ruleId);
      showToast.success(`Rule ${ruleId} deleted.`);
      await loadRegistryDetail(selectedRid);
      await loadRegistries();
    } catch (err) {
      showToast.error(getErrorMessage(err));
    }
  };

  const handleDeleteRegistry = async (ridToDelete = selectedRid) => {
    if (!ridToDelete) return;
    setDeletingRegistry(true);
    try {
      await rulesAPI.deleteRegistry(ridToDelete);
      showToast.success("Guideline rule registry deleted.");
      const remaining = registries.filter((r) => r.id !== ridToDelete);
      if (ridToDelete === selectedRid) {
        const nextRid = remaining[0]?.id || null;
        setSelectedRid(nextRid);
        if (!nextRid) {
          setRegistryDetail(null);
        }
      }
      if (activeRun?.registry_id === ridToDelete) {
        setActiveRun(null);
      }
      await loadRegistries();
      await loadRuns();
      setRegistryToDelete(null);
    } catch (err) {
      showToast.error(getErrorMessage(err));
    } finally {
      setDeletingRegistry(false);
    }
  };

  const confirmDeleteRegistry = (registry) => {
    if (!registry) return;
    setRegistryDropdownOpen(false);
    setRegistryToDelete(registry);
  };

  const handleDeleteAllRegistries = async () => {
    setDeletingAllRegistries(true);
    try {
      await rulesAPI.deleteAllRegistries();
      showToast.success("All guideline rules deleted.");
      setRegistries([]);
      setSelectedRid(null);
      setRegistryDetail(null);
      setActiveRun(null);
      setRunsList([]);
      setRegistryToDelete(null);
      await loadRegistries();
      await loadRuns();
    } catch (err) {
      showToast.error(getErrorMessage(err));
    } finally {
      setDeletingAllRegistries(false);
    }
  };

  const handleSeedRules = async () => {
    setSeedingRules(true);
    try {
      const res = await rulesAPI.seedRules();
      const { seeded_count = 0, skipped_count = 0, seeded = [] } = res.data || {};
      if (seeded_count > 0) {
        showToast.success(
          `Seeded ${seeded_count} guideline rule ${seeded_count === 1 ? "registry" : "registries"}${skipped_count ? ` (${skipped_count} already existed)` : ""}.`
        );
        if (!selectedRid && seeded[0]?.id) {
          setSelectedRid(seeded[0].id);
        }
      } else if (skipped_count > 0) {
        showToast.info(`All ${skipped_count} seed rule registries are already loaded.`);
      }
      await loadRegistries();
      if (selectedRid) {
        await loadRegistryDetail(selectedRid);
      }
    } catch (err) {
      showToast.error(getErrorMessage(err));
    } finally {
      setSeedingRules(false);
    }
  };

  const handleDownloadRepository = async () => {
    if (!selectedRid) return;
    try {
      const res = await rulesAPI.downloadRepositoryXlsx(selectedRid);
      triggerBlobDownload(res.data, `${selectedRid}_Rule_Repository.xlsx`);
    } catch (err) {
      showToast.error(getErrorMessage(err));
    }
  };

  const handleRunTape = async () => {
    if (!selectedRid) {
      showToast.error("Please select a rule registry first.");
      return;
    }
    if (!tapeFile) {
      showToast.error("Please select a _MASKED.xlsx loan tape file.");
      return;
    }
    setRunningTape(true);
    setTapeError(null);
    try {
      const formData = new FormData();
      formData.append("file", tapeFile);
      const res = await rulesAPI.uploadAndRunTape(selectedRid, formData);
      setActiveRun(res.data);
      showToast.success(`Processed ${res.data.loans?.length || 0} loans.`);
      await loadRuns();
    } catch (err) {
      const msg = err?.response?.data?.detail || getErrorMessage(err);
      setTapeError(msg);
      showToast.error(msg);
    } finally {
      setRunningTape(false);
    }
  };

  const handleSelectPastRun = async (runId) => {
    try {
      const res = await rulesAPI.getRunLoanList(runId);
      setActiveRun(res.data);
      setTapeError(null);
    } catch (err) {
      showToast.error(getErrorMessage(err));
    }
  };

  const handleDownloadLoanListXlsx = async () => {
    if (!activeRun?.run_id) return;
    try {
      const res = await rulesAPI.downloadLoanListXlsx(activeRun.run_id);
      triggerBlobDownload(res.data, `Loan_List_${activeRun.run_id}.xlsx`);
    } catch (err) {
      showToast.error(getErrorMessage(err));
    }
  };

  const handleDownloadLoanPdf = async (loanRef) => {
    if (!activeRun?.run_id) return;
    try {
      const res = await rulesAPI.downloadLoanPdf(activeRun.run_id, loanRef);
      triggerBlobDownload(res.data, `${loanRef}_rule_trace.pdf`);
    } catch (err) {
      showToast.error(getErrorMessage(err));
    }
  };

  const reg = registryDetail?.registry;
  const rules = reg?.rules || [];
  const documents = reg?.documents || [];
  const dataElements = reg?.data_elements || [];
  const rejected = registryDetail?.rejected || [];

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return rules.filter((r) => {
      if (statusFilter !== "ALL" && r.review_status !== statusFilter) return false;
      if (!q) return true;
      return [r.id, r.title, r.category, r.human_readable, r.applies_to]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [rules, ruleSearch, statusFilter]);

  const getTablePaginationProps = useCallback(
    (key, totalCount) => {
      const { current, pageSize } = tablePagination[key];
      const maxPage = Math.max(1, Math.ceil(totalCount / pageSize));
      const safeCurrent = Math.min(current, maxPage);
      return {
        current: safeCurrent,
        pageSize,
        total: totalCount,
        showSizeChanger: {
          getPopupContainer: () => document.body,
        },
        pageSizeOptions: [10, 15, 20, 50, 100],
        showTotal: (total, range) =>
          total > 0 ? `${range[0]}\u2013${range[1]} of ${total}` : "0 items",
        onChange: (page, nextPageSize) => {
          setTablePagination((prev) => {
            const prevEntry = prev[key];
            const sizeChanged = nextPageSize && nextPageSize !== prevEntry.pageSize;
            return {
              ...prev,
              [key]: {
                current: sizeChanged ? 1 : page,
                pageSize: nextPageSize || prevEntry.pageSize,
              },
            };
          });
        },
      };
    },
    [tablePagination]
  );

  const ruleColumns = [
    {
      title: "ID",
      dataIndex: "id",
      width: 110,
      render: (id, r) => (
        <div>
          <strong>{id}</strong>
          <div style={{ fontSize: 11, color: "var(--ld-gray-muted)" }}>
            p.{r.page ?? (Array.isArray(r.pages) && r.pages.length ? r.pages.join(", ") : "-")}
          </div>
        </div>
      ),
    },
    {
      title: "Rule (Human & Machine)",
      key: "rule",
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.title}</div>
          <div style={{ fontSize: 13, marginTop: 2 }}>{r.human_readable}</div>
          {r.machine_text?.test ? (
            <div className="glr-machine-code">
              {r.machine_text.scope ? `Scope: ${r.machine_text.scope} | ` : ""}
              {r.machine_text.test}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--ld-gray-muted)", marginTop: 4 }}>
              Human-only: {r.not_testable_reason || "Not machine testable"}
            </div>
          )}
          {(r.source_quotes || []).slice(0, 1).map((sq, idx) => {
            const quoteText = typeof sq === "string" ? sq : sq?.quote;
            const quotePage = typeof sq === "string" ? (r.page ?? r.pages?.[0]) : sq?.page;
            return (
              <div key={idx} className="glr-quote">
                "{quoteText}"{quotePage ? ` (p.${quotePage})` : ""}
              </div>
            );
          })}
        </div>
      ),
    },
    {
      title: "Status",
      dataIndex: "review_status",
      width: 140,
      render: (st) => <Tag color={REVIEW_TAG_COLORS[st] || "default"}>{st}</Tag>,
    },
    {
      title: "Actions",
      key: "actions",
      width: 250,
      render: (_, r) => (
        <Space size="small">
          <Button size="small" onClick={() => openEditModal(r)}>
            Edit
          </Button>
          {(r.review_status === "draft" || r.review_status === "checked") && (
            <Button
              size="small"
              type="primary"
              onClick={() => handleAdvanceRule(r.id)}
            >
              {r.review_status === "draft" ? "Check" : "Sign Off"}
            </Button>
          )}
          <Popconfirm
            title={`Delete rule ${r.id}?`}
            description="This rule will be permanently removed from the registry."
            onConfirm={() => handleDeleteRule(r.id)}
            okText="Delete"
            okButtonProps={{ danger: true }}
          >
            <Button size="small" danger icon={<Trash2 size={12} />}>
              Delete
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const runOutcomes = activeRun?.summary?.outcomes || {};

  return (
    <div className="glr-page">
      <div className="glr-header">
        <div>
          <h1 className="glr-title">Guideline Rules &amp; Loan Tape Evaluation</h1>
          {/* <p className="glr-subtitle">
            Extract structured rules from guidelines, review them via maker-checker, and evaluate PII-masked loan tapes.
          </p> */}
        </div>
        <Space wrap>
          <Select
            style={{ minWidth: 320 }}
            placeholder="Select a rule registry"
            value={selectedRid}
            open={registryDropdownOpen}
            onDropdownVisibleChange={setRegistryDropdownOpen}
            onChange={(val) => {
              setSelectedRid(val);
              setRegistryDropdownOpen(false);
            }}
            options={registries.map((r) => ({
              value: r.id,
              label: `${r.guideline_name} (${r.version_label || r.guideline_id}) — ${r.rule_count} rules`,
              registry: r,
            }))}
            optionRender={(option) => {
              const regItem =
                option?.data?.registry ||
                registries.find((item) => item.id === option.value);
              return (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {option.label}
                  </span>
                  {regItem && (
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<Trash2 size={14} />}
                      aria-label={`Delete ${regItem.guideline_name}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        confirmDeleteRegistry(regItem);
                      }}
                    />
                  )}
                </div>
              );
            }}
          />
          <Button icon={<Layers size={14} />} onClick={loadRegistries}>
            Refresh
          </Button>
          <Button
            icon={<Plus size={14} />}
            loading={seedingRules}
            onClick={handleSeedRules}
          >
            Seed Rules
          </Button>
          {registries.length > 0 && (
            <Popconfirm
              title="Delete all guideline rules?"
              description="This will permanently delete all guideline rule registries, their rules, and associated runs."
              onConfirm={handleDeleteAllRegistries}
              okText="Delete All"
              okButtonProps={{ danger: true }}
            >
              <Button
                danger
                icon={<Trash2 size={14} />}
                loading={deletingAllRegistries}
              >
                Delete All
              </Button>
            </Popconfirm>
          )}
          {/* {selectedRid && (
            <Popconfirm
              title="Delete this rule registry?"
              description="This will permanently delete this guideline rule registry, its rules, and associated runs."
              onConfirm={() => handleDeleteRegistry(selectedRid)}
              okText="Delete"
              okButtonProps={{ danger: true }}
            >
              <Button
                danger
                icon={<Trash2 size={14} />}
                loading={deletingRegistry}
              >
                Delete
              </Button>
            </Popconfirm>
          )} */}
        </Space>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: "rules",
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Shield size={15} />
                Rule Extraction &amp; Review
              </span>
            ),
            children: (
              <>
                {/* Extraction Card */}
                <div className="glr-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                        Extract Rules from Guideline
                      </h3>
                      {/* <span style={{ fontSize: 12, color: "#6b7280" }}>
                        Only guideline text is sent to the LLM; loan data never leaves your environment.
                      </span> */}
                    </div>
                    <Space>
                      <Button
                        type={extractMode === "pdf" ? "primary" : "default"}
                        size="small"
                        onClick={() => setExtractMode("pdf")}
                      >
                        Upload Guideline PDF
                      </Button>
                      <Button
                        type={extractMode === "ingest" ? "primary" : "default"}
                        size="small"
                        onClick={() => setExtractMode("ingest")}
                      >
                        From Ingest History
                      </Button>
                    </Space>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14, alignItems: "center" }}>
                    {extractMode === "pdf" ? (
                      <>
                        <Upload
                          accept=".pdf"
                          maxCount={1}
                          beforeUpload={(f) => {
                            setPdfFile(f);
                            return false;
                          }}
                          onRemove={() => setPdfFile(null)}
                          fileList={pdfFile ? [pdfFile] : []}
                        >
                          <Button icon={<FileText size={14} />}>Select PDF</Button>
                        </Upload>
                        <Input
                          placeholder="Guideline Name (optional)"
                          style={{ width: 220 }}
                          value={guidelineName}
                          onChange={(e) => setGuidelineName(e.target.value)}
                        />
                        <Input
                          placeholder="Version (e.g. v2.8)"
                          style={{ width: 130 }}
                          value={versionLabel}
                          onChange={(e) => setVersionLabel(e.target.value)}
                        />
                        <Input
                          placeholder="Lender (optional)"
                          style={{ width: 160 }}
                          value={lender}
                          onChange={(e) => setLender(e.target.value)}
                        />
                      </>
                    ) : (
                      <Select
                        style={{ minWidth: 340 }}
                        placeholder="Select an ingested guideline record"
                        value={selectedIngestId}
                        onChange={setSelectedIngestId}
                        options={ingestList.map((item) => ({
                          value: item.id,
                          label: `${item.investor || "Guideline"} ${item.version || ""} — ${item.uploadedFile || item.id}`,
                        }))}
                      />
                    )}
                    <Button
                      type="primary"
                      icon={<FileSearch size={14} />}
                      loading={extracting}
                      onClick={handleExtractRules}
                    >
                      {extracting ? "Extracting..." : "Extract Rules"}
                    </Button>
                  </div>
                </div>

                {/* Live Registry Results */}
                {reg && (
                  <>
                    <div className="glr-stats-grid">
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">Documents</div>
                        <div className="glr-stat-value">{documents.length}</div>
                      </div>
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">Data Elements</div>
                        <div className="glr-stat-value">{dataElements.length}</div>
                      </div>
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">Total Rules</div>
                        <div className="glr-stat-value">{rules.length}</div>
                      </div>
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">Machine Executable</div>
                        <div className="glr-stat-value">
                          {rules.filter((r) => r.machine !== null).length}
                        </div>
                      </div>
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">Signed Off</div>
                        <div className="glr-stat-value clean">
                          {rules.filter((r) => r.review_status === "signed_off").length}
                        </div>
                      </div>
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">Rejected</div>
                        <div className="glr-stat-value fail">{rejected.length}</div>
                      </div>
                    </div>

                    <div className="glr-card">
                      <Tabs
                        defaultActiveKey="rule-list"
                        tabBarExtraContent={
                          <Button
                            icon={<Download size={14} />}
                            onClick={handleDownloadRepository}
                          >
                            Download Rule_Repository.xlsx
                          </Button>
                        }
                        items={[
                          {
                            key: "rule-list",
                            label: `Rules (${rules.length})`,
                            children: (
                              <>
                                <Space style={{ marginBottom: 12 }} wrap>
                                  <Input.Search
                                    placeholder="Search rule ID, title, text..."
                                    style={{ width: 280 }}
                                    value={ruleSearch}
                                    onChange={(e) => {
                                      setRuleSearch(e.target.value);
                                      setTablePagination((prev) => ({
                                        ...prev,
                                        rules: { ...prev.rules, current: 1 },
                                      }));
                                    }}
                                    allowClear
                                  />
                                  <Select
                                    style={{ width: 180 }}
                                    value={statusFilter}
                                    onChange={(val) => {
                                      setStatusFilter(val);
                                      setTablePagination((prev) => ({
                                        ...prev,
                                        rules: { ...prev.rules, current: 1 },
                                      }));
                                    }}
                                    options={[
                                      { value: "ALL", label: "All Statuses" },
                                      { value: "draft", label: "Draft" },
                                      { value: "checked", label: "Checked" },
                                      { value: "signed_off", label: "Signed Off" },
                                      { value: "poc_unreviewed", label: "POC Unreviewed" },
                                    ]}
                                  />
                                </Space>
                                <Table
                                  rowKey={(r, idx) => r.id || String(idx)}
                                  loading={loadingRegistry}
                                  dataSource={filteredRules}
                                  columns={ruleColumns}
                                  pagination={getTablePaginationProps("rules", filteredRules.length)}
                                  size="middle"
                                />
                              </>
                            ),
                          },
                          {
                            key: "docs",
                            label: `Documents (${documents.length})`,
                            children: (
                              <Table
                                rowKey={(d, idx) => d.id || String(idx)}
                                dataSource={documents}
                                columns={[
                                  { title: "ID", dataIndex: "id", width: 200 },
                                  { title: "Document Name", dataIndex: "name" },
                                  { title: "Notes", dataIndex: "notes" },
                                ]}
                                pagination={getTablePaginationProps("docs", documents.length)}
                                size="small"
                              />
                            ),
                          },
                          {
                            key: "elements",
                            label: `Data Elements (${dataElements.length})`,
                            children: (
                              <Table
                                rowKey={(el, idx) => el.id || String(idx)}
                                dataSource={dataElements}
                                columns={[
                                  { title: "Data Element (Document.Element)", dataIndex: "id" },
                                  { title: "Type", dataIndex: "type", width: 120 },
                                  { title: "Unit", dataIndex: "unit", width: 100 },
                                  { title: "Mapping Status", dataIndex: "mapping_status", width: 140 },
                                ]}
                                pagination={getTablePaginationProps("elements", dataElements.length)}
                                size="small"
                              />
                            ),
                          },
                          {
                            key: "rejected",
                            label: `Rejected (${rejected.length})`,
                            children: (
                              <Table
                                rowKey={(_, idx) => String(idx)}
                                dataSource={rejected}
                                columns={[
                                  { title: "Title", dataIndex: "title" },
                                  { title: "Reason", dataIndex: "reason" },
                                  { title: "Page", dataIndex: "page", width: 80 },
                                ]}
                                pagination={getTablePaginationProps("rejected", rejected.length)}
                                size="small"
                              />
                            ),
                          },
                        ]}
                      />
                    </div>
                  </>
                )}
              </>
            ),
          },
          {
            key: "tape",
            label: (
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={15} />
                Loan Tape Evaluation &amp; Results
              </span>
            ),
            children: (
              <>
                <div className="glr-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                        Run Rules on PII-Masked Loan Tape
                      </h3>
                      <span style={{ fontSize: 12, color: "var(--ld-gray-muted)" }}>
                        Filename must contain <code>_MASKED</code> and include a <code>PII_Mask_Log</code> sheet.
                      </span>
                    </div>
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 14, alignItems: "center" }}>
                    <Upload
                      accept=".xlsx"
                      maxCount={1}
                      beforeUpload={(f) => {
                        setTapeFile(f);
                        setTapeError(null);
                        return false;
                      }}
                      onRemove={() => setTapeFile(null)}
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

                    {runsList.length > 0 && (
                      <Select
                        style={{ minWidth: 280, marginLeft: "auto" }}
                        placeholder="Load a previous run"
                        value={activeRun?.run_id}
                        onChange={handleSelectPastRun}
                        options={runsList.map((r) => ({
                          value: r.id,
                          label: `${r.tape_filename} (${r.summary?.loans ?? "?"} loans)`,
                        }))}
                      />
                    )}
                  </div>

                  {tapeError && (
                    <Alert
                      type="error"
                      showIcon
                      style={{ marginTop: 12 }}
                      message="Tape Rejected"
                      description={tapeError}
                    />
                  )}
                  {/* {reg && rules.some((r) => r.review_status !== "signed_off") && (
                    <Alert
                      type="warning"
                      showIcon
                      style={{ marginTop: 12 }}
                      message="Registry Contains Unapproved Rules"
                      description={`${rules.filter((r) => r.review_status !== "signed_off").length} of ${rules.length} rules in the selected registry are not signed off (draft, checked, or poc_unreviewed).`}
                    />
                  )} */}
                </div>

                {/* Live Loan Evaluation Results */}
                {activeRun && (
                  <>
                    {activeRun.summary?.review_gate && !activeRun.summary.review_gate.all_signed_off && (
                      <Alert
                        type="warning"
                        showIcon
                        style={{ marginBottom: 12 }}
                        message="Run Executed With Non-Signed-Off Rules"
                        description={`${activeRun.summary.review_gate.non_signed_off_count} of ${activeRun.summary.review_gate.total_rules} rules in this run were not signed off.`}
                      />
                    )}
                    <div className="glr-stats-grid">
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">Total Loans</div>
                        <div className="glr-stat-value">{activeRun.loans?.length || 0}</div>
                      </div>
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">FAIL</div>
                        <div className="glr-stat-value fail">{runOutcomes.FAIL ?? 0}</div>
                      </div>
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">REVIEW</div>
                        <div className="glr-stat-value review">{runOutcomes.REVIEW ?? 0}</div>
                      </div>
                      <div className="glr-stat-card">
                        <div className="glr-stat-label">CLEAN</div>
                        <div className="glr-stat-value clean">{runOutcomes.CLEAN ?? 0}</div>
                      </div>
                    </div>

                    <div className="glr-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                        <div>
                          <strong>Results for:</strong> {activeRun.tape_filename}
                        </div>
                        <Button
                          type="primary"
                          icon={<Download size={14} />}
                          onClick={handleDownloadLoanListXlsx}
                        >
                          Download Loan_List.xlsx
                        </Button>
                      </div>
                      <LoanList
                        loans={activeRun.loans || []}
                        onDownloadPdf={handleDownloadLoanPdf}
                      />
                    </div>
                  </>
                )}
              </>
            ),
          },
        ]}
      />

      {/* Edit Rule Modal */}
      <Modal
        title={`Edit Rule ${editingRule?.id || ""}`}
        open={!!editingRule}
        onCancel={() => setEditingRule(null)}
        onOk={handleSaveRuleEdit}
        confirmLoading={savingRule}
        okText="Save (Resets to Draft)"
      >
        <Form form={editForm} layout="vertical">
          <Form.Item name="title" label="Title" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="human_readable" label="Human-Readable Rule" rules={[{ required: true }]}>
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item name="applies_to" label="Applies To">
            <Input />
          </Form.Item>
          <Form.Item name="threshold" label="Threshold">
            <Input />
          </Form.Item>
          <Form.Item name="if_it_fails" label="If It Fails">
            <Input />
          </Form.Item>
          <Form.Item name="category" label="Category">
            <Input />
          </Form.Item>
          <Form.Item name="not_testable_reason" label="Not-Testable Reason (if human-only)">
            <Input />
          </Form.Item>
          <Form.Item name="machine_json" label="Machine Rule (DSL JSON)">
            <Input.TextArea
              rows={6}
              style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 }}
              placeholder='Optional JSON tree, e.g. {"op": "lte", ...}'
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* Delete Registry Confirmation Modal */}
      <Modal
        title={`Delete "${registryToDelete?.guideline_name || ""}"?`}
        open={!!registryToDelete}
        onCancel={() => !deletingRegistry && setRegistryToDelete(null)}
        onOk={() => handleDeleteRegistry(registryToDelete?.id)}
        confirmLoading={deletingRegistry}
        okText="Delete"
        okButtonProps={{ danger: true }}
      >
        <p style={{ margin: 0 }}>
          This will permanently delete this guideline rule registry, its rules, and associated runs.
        </p>
      </Modal>
    </div>
  );
}
