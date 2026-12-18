import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Drawer,
  Empty,
  Form,
  Input,
  Popconfirm,
  Progress,
  Result,
  Skeleton,
  Table,
  Tabs,
} from "antd";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Layers,
  Search,
  Trash2,
} from "../../components/common/LucideIcons";
import ConfirmModal from "../../components/ConfirmModal";
import { rulesAPI } from "../../services/api";
import { decodeRecordId } from "../../utils/routeCipher";
import { showToast, getErrorMessage } from "../../utils/toast";
import StatusBadge from "./StatusBadge";
import {
  STATUS_META,
  slugifyCategory,
  triggerBlobDownload,
} from "./rulesUtils";
import "./GuidelineRulesPage.css";

export default function GuidelineRegistryDetailPage() {
  const { encryptedId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const searchInputRef = useRef(null);

  const registryId = useMemo(() => {
    try {
      return decodeRecordId(encryptedId);
    } catch {
      return null;
    }
  }, [encryptedId]);

  const [registryDetail, setRegistryDetail] = useState(
    location.state?.registryDetail || null
  );
  const [loading, setLoading] = useState(!location.state?.registryDetail);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);

  const [activeView, setActiveView] = useState("rules"); // "rules" | "docs" | "elements" | "rejected"
  const [ruleSearch, setRuleSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [logicFilter, setLogicFilter] = useState("ALL");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [expandedRuleIds, setExpandedRuleIds] = useState({});

  const [tablePagination, setTablePagination] = useState({
    docs: { current: 1, pageSize: 20 },
    elements: { current: 1, pageSize: 20 },
    rejected: { current: 1, pageSize: 20 },
  });

  const [editingRule, setEditingRule] = useState(null);
  const [editForm] = Form.useForm();
  const [savingRule, setSavingRule] = useState(false);
  const [editError, setEditError] = useState(null);
  const [showAdvancedDsl, setShowAdvancedDsl] = useState(false);
  const [advancingRuleId, setAdvancingRuleId] = useState(null);
  const [downloadingRepo, setDownloadingRepo] = useState(false);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingRegistry, setDeletingRegistry] = useState(false);

  const loadRegistryDetail = useCallback(async () => {
    if (!registryId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await rulesAPI.getRegistry(registryId);
      setRegistryDetail(res.data);
    } catch (err) {
      const msg = getErrorMessage(err);
      setLoadError(msg);
      showToast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [registryId]);

  useEffect(() => {
    loadRegistryDetail();
  }, [loadRegistryDetail]);

  // Press '/' outside inputs to focus rule search
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "/" && activeView === "rules" && !editingRule) {
        const tag = document.activeElement?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeView, editingRule]);

  const handleBack = useCallback(() => {
    navigate("/rules", { state: { activeTab: "rules" } });
  }, [navigate]);

  const handleAdvanceRule = async (ruleId) => {
    if (!registryId) return;
    setAdvancingRuleId(ruleId);
    setActionError(null);
    try {
      const res = await rulesAPI.advanceRule(registryId, ruleId);
      const nextStatusLabel =
        STATUS_META[res.data.review_status]?.label || res.data.review_status;
      showToast.success(`Rule ${ruleId} moved to ${nextStatusLabel}`);
      await loadRegistryDetail();
    } catch (err) {
      const msg = getErrorMessage(err);
      setActionError(msg);
      showToast.error(msg);
    } finally {
      setAdvancingRuleId(null);
    }
  };

  const openEditModal = (rule) => {
    setEditingRule(rule);
    setEditError(null);
    setShowAdvancedDsl(false);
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
    if (!editingRule || !registryId) return;
    setSavingRule(true);
    setEditError(null);
    try {
      const values = await editForm.validateFields();
      const { machine_json, ...rest } = values;
      const payload = { ...rest };
      if (machine_json && machine_json.trim()) {
        try {
          const parsed = JSON.parse(machine_json);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            const msg = "Machine Rule JSON must be a JSON object.";
            setEditError(msg);
            showToast.error(msg);
            setSavingRule(false);
            return;
          }
          payload.machine = parsed;
        } catch (jsonErr) {
          const msg = `Invalid Machine Rule JSON: ${jsonErr.message}`;
          setEditError(msg);
          showToast.error(msg);
          setSavingRule(false);
          return;
        }
      }
      await rulesAPI.editRule(registryId, editingRule.id, payload);
      showToast.success(`Rule ${editingRule.id} updated (reset to Draft).`);
      setEditingRule(null);
      setEditError(null);
      await loadRegistryDetail();
    } catch (err) {
      const msg = getErrorMessage(err);
      setEditError(msg);
      showToast.error(msg);
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (ruleId) => {
    if (!registryId) return;
    setActionError(null);
    try {
      await rulesAPI.deleteRule(registryId, ruleId);
      showToast.success(`Rule ${ruleId} deleted.`);
      await loadRegistryDetail();
    } catch (err) {
      const msg = getErrorMessage(err);
      setActionError(msg);
      showToast.error(msg);
    }
  };

  const handleDeleteRegistry = async () => {
    if (!registryId) return;
    setDeletingRegistry(true);
    setActionError(null);
    try {
      await rulesAPI.deleteRegistry(registryId);
      showToast.success("Guideline rule registry deleted.");
      navigate("/rules", { state: { activeTab: "rules" } });
    } catch (err) {
      const msg = getErrorMessage(err);
      setActionError(msg);
      showToast.error(msg);
      setDeletingRegistry(false);
    }
  };

  const handleDownloadRepository = useCallback(async () => {
    if (!registryId) return;
    setDownloadingRepo(true);
    setActionError(null);
    try {
      const res = await rulesAPI.downloadRepositoryXlsx(registryId);
      triggerBlobDownload(res.data, `${registryId}_Rule_Repository.xlsx`);
    } catch (err) {
      const msg = getErrorMessage(err);
      setActionError(msg);
      showToast.error(msg);
    } finally {
      setDownloadingRepo(false);
    }
  }, [registryId]);

  const reg = registryDetail?.registry;
  const headerInfo = location.state?.registry;
  const guidelineMeta = reg?.guideline || {};
  const rules = useMemo(() => reg?.rules || [], [reg]);
  const documents = reg?.documents || [];
  const dataElements = reg?.data_elements || [];
  const rejected = registryDetail?.rejected || [];

  const ruleStats = useMemo(() => {
    let draft = 0;
    let checked = 0;
    let signedOff = 0;
    let unreviewed = 0;
    let automated = 0;
    let humanOnly = 0;
    for (const r of rules) {
      if (r.review_status === "draft") draft += 1;
      else if (r.review_status === "checked") checked += 1;
      else if (r.review_status === "signed_off") signedOff += 1;
      else unreviewed += 1;

      if (r.machine !== null && r.machine !== undefined) automated += 1;
      else humanOnly += 1;
    }
    const total = rules.length;
    const readinessPct = total > 0 ? Math.round((signedOff / total) * 100) : 0;
    return { total, draft, checked, signedOff, unreviewed, automated, humanOnly, readinessPct };
  }, [rules]);

  const categories = useMemo(() => {
    const map = new Map();
    for (const r of rules) {
      const name = r.category?.trim() || "General";
      const entry = map.get(name) || { name, total: 0 };
      entry.total += 1;
      map.set(name, entry);
    }
    return Array.from(map.values());
  }, [rules]);

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return rules.filter((r) => {
      if (statusFilter !== "ALL" && r.review_status !== statusFilter) return false;
      if (logicFilter === "AUTOMATED" && !(r.machine !== null && r.machine !== undefined)) {
        return false;
      }
      if (logicFilter === "HUMAN" && r.machine !== null && r.machine !== undefined) {
        return false;
      }
      const catName = r.category?.trim() || "General";
      if (selectedCategory !== "ALL" && catName !== selectedCategory) return false;
      if (!q) return true;
      return [
        r.id,
        r.title,
        r.category,
        r.human_readable,
        r.applies_to,
        r.threshold,
        r.if_it_fails,
        r.machine_text?.test,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [rules, ruleSearch, statusFilter, logicFilter, selectedCategory]);

  const groupedRules = useMemo(() => {
    const map = new Map();
    for (const r of filteredRules) {
      const catName = r.category?.trim() || "General";
      if (!map.has(catName)) map.set(catName, []);
      map.get(catName).push(r);
    }
    return Array.from(map.entries()).map(([category, items]) => ({
      category,
      id: slugifyCategory(category),
      items,
    }));
  }, [filteredRules]);

  const hasActiveFilters =
    ruleSearch.trim() !== "" ||
    statusFilter !== "ALL" ||
    logicFilter !== "ALL" ||
    selectedCategory !== "ALL";

  const clearAllFilters = () => {
    setRuleSearch("");
    setStatusFilter("ALL");
    setLogicFilter("ALL");
    setSelectedCategory("ALL");
  };

  const allVisibleExpanded =
    filteredRules.length > 0 && filteredRules.every((r) => !!expandedRuleIds[r.id]);

  const toggleExpandAllVisible = () => {
    if (allVisibleExpanded) {
      setExpandedRuleIds({});
      return;
    }
    const next = {};
    for (const r of filteredRules) {
      next[r.id] = true;
    }
    setExpandedRuleIds(next);
  };

  const toggleRuleExpanded = (ruleId) => {
    setExpandedRuleIds((prev) => ({
      ...prev,
      [ruleId]: !prev[ruleId],
    }));
  };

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
        pageSizeOptions: [10, 20, 50, 100],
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

  if (!registryId) {
    return (
      <div className="glr-page">
        <Result
          status="404"
          title="Registry Not Found"
          subTitle="The requested rule registry link is invalid."
          extra={
            <Button type="primary" onClick={handleBack}>
              Back to Guidelines &amp; Rules
            </Button>
          }
        />
      </div>
    );
  }

  const displayName =
    guidelineMeta.name || headerInfo?.guideline_name || reg?.guideline_name || "Guideline Registry";
  const displayLender = guidelineMeta.lender || headerInfo?.lender || "";
  const displayVersion =
    guidelineMeta.version_label || headerInfo?.version_label || guidelineMeta.id || "";

  return (
    <div className="glr-page">
      {/* Detail Header Bar */}
      <header className="glr-detail-header">
        <div className="glr-detail-header-left">
          <Button icon={<ChevronLeft size={15} />} onClick={handleBack}>
            Back
          </Button>
          <div>
            <h1 className="glr-title">{displayName}</h1>
            <p className="glr-subtitle">
              {[displayLender, displayVersion, `${rules.length} rules`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>

        <div className="glr-header-actions">
          <Button icon={<Layers size={14} />} onClick={loadRegistryDetail} loading={loading}>
            Refresh
          </Button>
          <Button
            icon={<Download size={14} />}
            onClick={handleDownloadRepository}
            loading={downloadingRepo}
            disabled={!reg}
          >
            Download Rule_Repository.xlsx
          </Button>
          <Button
            danger
            icon={<Trash2 size={14} />}
            onClick={() => setDeleteModalOpen(true)}
          >
            Delete Registry
          </Button>
        </div>
      </header>

      {loading && !reg ? (
        <div className="glr-card">
          <Skeleton active paragraph={{ rows: 8 }} />
        </div>
      ) : loadError && !reg ? (
        <Result
          status="error"
          title="Unable to Load Rule Registry"
          subTitle={loadError}
          extra={[
            <Button key="retry" onClick={loadRegistryDetail}>
              Retry
            </Button>,
            <Button key="back" type="primary" onClick={handleBack}>
              Back to Guidelines &amp; Rules
            </Button>,
          ]}
        />
      ) : (
        <div className="glr-rules-shell">
          {actionError && (
            <Alert
              type="error"
              showIcon
              closable
              onClose={() => setActionError(null)}
              style={{ marginBottom: 14 }}
              message="Action Failed"
              description={actionError}
            />
          )}
          {/* Readiness & Interactive Status Filter Strip */}
          <section className="glr-readiness-bar" aria-label="Review readiness and status filters">
            <div className="glr-readiness-top">
              <div className="glr-readiness-meta">
                <span className="glr-readiness-title">Sign-Off Readiness</span>
                <span className="glr-readiness-fraction">
                  {ruleStats.signedOff} of {ruleStats.total} rules signed off (
                  {ruleStats.readinessPct}%)
                </span>
              </div>
              <div className="glr-readiness-substats">
                <span>{ruleStats.automated} Automated</span>
                <span aria-hidden="true">·</span>
                <span>{ruleStats.humanOnly} Human Review</span>
                <span aria-hidden="true">·</span>
                <span>{documents.length} Docs</span>
                {rejected.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="glr-text-danger">{rejected.length} Rejected</span>
                  </>
                )}
              </div>
            </div>
            <Progress
              percent={ruleStats.readinessPct}
              showInfo={false}
              strokeColor="var(--ld-green)"
              trailColor="var(--ld-gray-border)"
              size="small"
            />

            <div className="glr-status-pills" role="group" aria-label="Filter by review status">
              {[
                { key: "ALL", label: "All Rules", count: ruleStats.total },
                { key: "draft", label: "Draft", count: ruleStats.draft },
                { key: "checked", label: "Checked", count: ruleStats.checked },
                { key: "signed_off", label: "Signed Off", count: ruleStats.signedOff },
                ...(ruleStats.unreviewed > 0
                  ? [{ key: "poc_unreviewed", label: "Unreviewed", count: ruleStats.unreviewed }]
                  : []),
              ].map((pill) => {
                const active = activeView === "rules" && statusFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    aria-pressed={active}
                    className={`glr-filter-pill ${active ? "is-active" : ""}`}
                    onClick={() => {
                      setActiveView("rules");
                      setStatusFilter(pill.key);
                    }}
                  >
                    <span>{pill.label}</span>
                    <span className="glr-filter-pill-count">{pill.count}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Horizontal Sub-Tabs: Rules / Documents / Data Elements / Rejected */}
          <Tabs
            activeKey={activeView}
            onChange={setActiveView}
            className="glr-subtabs"
            items={[
              {
                key: "rules",
                label: `Rules (${rules.length})`,
                children: (
                  <>
                    {categories.length > 1 && (
                      <nav className="glr-mobile-toc" aria-label="Rule categories">
                        <button
                          type="button"
                          className={`glr-toc-chip ${
                            selectedCategory === "ALL" ? "is-active" : ""
                          }`}
                          onClick={() => setSelectedCategory("ALL")}
                        >
                          All ({rules.length})
                        </button>
                        {categories.map((cat) => (
                          <button
                            key={cat.name}
                            type="button"
                            className={`glr-toc-chip ${
                              selectedCategory === cat.name ? "is-active" : ""
                            }`}
                            onClick={() => setSelectedCategory(cat.name)}
                          >
                            {cat.name} ({cat.total})
                          </button>
                        ))}
                      </nav>
                    )}

                    <div className="glr-workspace">
                      <aside className="glr-toc-rail" aria-label="Rule categories">
                        <div className="glr-toc-group">
                          <div className="glr-toc-heading">Categories</div>
                          <button
                            type="button"
                            className={`glr-toc-item ${
                              selectedCategory === "ALL" ? "is-active" : ""
                            }`}
                            onClick={() => setSelectedCategory("ALL")}
                          >
                            <span className="glr-toc-name">All Categories</span>
                            <span className="glr-toc-badge">{rules.length}</span>
                          </button>
                          {categories.map((cat) => (
                            <button
                              key={cat.name}
                              type="button"
                              className={`glr-toc-item ${
                                selectedCategory === cat.name ? "is-active" : ""
                              }`}
                              onClick={() => setSelectedCategory(cat.name)}
                            >
                              <span className="glr-toc-name">{cat.name}</span>
                              <span className="glr-toc-badge">{cat.total}</span>
                            </button>
                          ))}
                        </div>
                      </aside>

                      <div className="glr-main-canvas">
                        <div className="glr-toolbar">
                          <div className="glr-search-wrap">
                            <Search size={15} className="glr-search-icon" aria-hidden="true" />
                            <input
                              ref={searchInputRef}
                              type="search"
                              className="glr-search-input"
                              aria-label="Search rules"
                              placeholder="Search rule ID, title, threshold, or plain text (press /)"
                              value={ruleSearch}
                              onChange={(e) => setRuleSearch(e.target.value)}
                            />
                            {ruleSearch && (
                              <button
                                type="button"
                                className="glr-search-clear"
                                aria-label="Clear search"
                                onClick={() => setRuleSearch("")}
                              >
                                Clear
                              </button>
                            )}
                          </div>

                          <div className="glr-toolbar-right">
                            <div className="glr-logic-seg" role="group" aria-label="Logic type">
                              {[
                                { key: "ALL", label: "All Logic" },
                                { key: "AUTOMATED", label: "Automated" },
                                { key: "HUMAN", label: "Human-Only" },
                              ].map((opt) => (
                                <button
                                  key={opt.key}
                                  type="button"
                                  aria-pressed={logicFilter === opt.key}
                                  className={logicFilter === opt.key ? "is-active" : ""}
                                  onClick={() => setLogicFilter(opt.key)}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>

                            {filteredRules.length > 0 && (
                              <Button size="middle" onClick={toggleExpandAllVisible}>
                                {allVisibleExpanded ? "Collapse All" : "Expand Details"}
                              </Button>
                            )}
                          </div>
                        </div>

                        <div className="glr-results-meta">
                          <span>
                            Showing <strong>{filteredRules.length}</strong> of{" "}
                            <strong>{rules.length}</strong> rules
                            {selectedCategory !== "ALL" ? ` in ${selectedCategory}` : ""}
                          </span>
                          {hasActiveFilters && (
                            <button
                              type="button"
                              className="glr-reset-link"
                              onClick={clearAllFilters}
                            >
                              Reset all filters
                            </button>
                          )}
                        </div>

                        {groupedRules.length === 0 ? (
                          <div className="glr-card glr-empty-filter">
                            <Empty description="No rules match your current search or filters.">
                              <Button onClick={clearAllFilters}>Reset Filters</Button>
                            </Empty>
                          </div>
                        ) : (
                          <div className="glr-sections-stack">
                            {groupedRules.map((group) => (
                              <section
                                key={group.category}
                                id={group.id}
                                className="glr-category-section"
                                aria-labelledby={`${group.id}-heading`}
                              >
                                <div className="glr-category-header">
                                  <h2 id={`${group.id}-heading`} className="glr-category-title">
                                    {group.category}
                                  </h2>
                                  <span className="glr-category-count">
                                    {group.items.length}{" "}
                                    {group.items.length === 1 ? "rule" : "rules"}
                                  </span>
                                </div>

                                <div className="glr-rule-list">
                                  {group.items.map((r) => {
                                    const isExpanded = !!expandedRuleIds[r.id];
                                    const isAutomated =
                                      r.machine !== null && r.machine !== undefined;
                                    const statusMeta = STATUS_META[r.review_status] || {};
                                    const needsAction =
                                      r.review_status === "draft" ||
                                      r.review_status === "checked" ||
                                      r.review_status === "poc_unreviewed";
                                    const pageDisplay =
                                      r.page ??
                                      (Array.isArray(r.pages) && r.pages.length
                                        ? r.pages.join(", ")
                                        : null);
                                    const quotes = Array.isArray(r.source_quotes)
                                      ? r.source_quotes
                                      : [];

                                    return (
                                      <article
                                        key={r.id}
                                        className={`glr-rule-card ${
                                          needsAction ? "glr-rule-card--attention" : ""
                                        }`}
                                      >
                                        <div className="glr-rule-card-top">
                                          <div className="glr-rule-identifiers">
                                            <span className="glr-rule-id">{r.id}</span>
                                            {pageDisplay && (
                                              <span className="glr-rule-page">
                                                p. {pageDisplay}
                                              </span>
                                            )}
                                            <span
                                              className={`glr-logic-pill ${
                                                isAutomated ? "is-auto" : "is-human"
                                              }`}
                                            >
                                              {isAutomated ? "Automated" : "Human Review"}
                                            </span>
                                          </div>
                                          <StatusBadge status={r.review_status} />
                                        </div>

                                        <h3 className="glr-rule-title">{r.title}</h3>
                                        <p className="glr-rule-prose">{r.human_readable}</p>

                                        {(r.applies_to || r.threshold || r.if_it_fails) && (
                                          <dl className="glr-rule-facts">
                                            <div className="glr-rule-fact">
                                              <dt>Applies to</dt>
                                              <dd>{r.applies_to || "All eligible loans"}</dd>
                                            </div>
                                            <div className="glr-rule-fact">
                                              <dt>Requirement / Threshold</dt>
                                              <dd>{r.threshold || "See rule summary"}</dd>
                                            </div>
                                            <div className="glr-rule-fact">
                                              <dt>If not met</dt>
                                              <dd>{r.if_it_fails || "Manual underwriting review"}</dd>
                                            </div>
                                          </dl>
                                        )}

                                        <div className="glr-rule-disclosure">
                                          <button
                                            type="button"
                                            className="glr-disclosure-btn"
                                            aria-expanded={isExpanded}
                                            aria-controls={`details-${r.id}`}
                                            onClick={() => toggleRuleExpanded(r.id)}
                                          >
                                            {isExpanded ? (
                                              <ChevronDown size={15} aria-hidden="true" />
                                            ) : (
                                              <ChevronRight size={15} aria-hidden="true" />
                                            )}
                                            <span>
                                              {isExpanded
                                                ? "Hide source quote & logic"
                                                : "View source quote & logic"}
                                            </span>
                                            {quotes.length > 0 && (
                                              <span className="glr-disclosure-meta">
                                                {quotes.length}{" "}
                                                {quotes.length === 1 ? "citation" : "citations"}
                                              </span>
                                            )}
                                          </button>

                                          {isExpanded && (
                                            <div
                                              id={`details-${r.id}`}
                                              className="glr-disclosure-panel"
                                            >
                                              {r.machine_text?.test ? (
                                                <div className="glr-detail-block">
                                                  <div className="glr-detail-label">
                                                    Machine Evaluation Logic
                                                  </div>
                                                  <pre className="glr-machine-code">
                                                    {r.machine_text.scope
                                                      ? `Scope: ${r.machine_text.scope}\n`
                                                      : ""}
                                                    {r.machine_text.test}
                                                  </pre>
                                                </div>
                                              ) : (
                                                <div className="glr-detail-block">
                                                  <div className="glr-detail-label">
                                                    Human Review Note
                                                  </div>
                                                  <p className="glr-human-note">
                                                    {r.not_testable_reason ||
                                                      "Not machine-testable; requires underwriter verification."}
                                                  </p>
                                                </div>
                                              )}

                                              {quotes.length > 0 && (
                                                <div className="glr-detail-block">
                                                  <div className="glr-detail-label">
                                                    Guideline Source Excerpts
                                                  </div>
                                                  <div className="glr-quotes-list">
                                                    {quotes.map((sq, idx) => {
                                                      const quoteText =
                                                        typeof sq === "string" ? sq : sq?.quote;
                                                      const quotePage =
                                                        typeof sq === "string"
                                                          ? r.page ?? r.pages?.[0]
                                                          : sq?.page;
                                                      return (
                                                        <blockquote key={idx} className="glr-quote">
                                                          <span>&ldquo;{quoteText}&rdquo;</span>
                                                          {quotePage && (
                                                            <cite className="glr-quote-cite">
                                                              p. {quotePage}
                                                            </cite>
                                                          )}
                                                        </blockquote>
                                                      );
                                                    })}
                                                  </div>
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        </div>

                                        <div className="glr-rule-actions">
                                          <div className="glr-rule-actions-left">
                                            <Button
                                              className="glr-touch-btn"
                                              onClick={() => openEditModal(r)}
                                            >
                                              Edit
                                            </Button>
                                            <Popconfirm
                                              title={`Delete rule ${r.id}?`}
                                              description="This rule will be permanently removed from the registry."
                                              onConfirm={() => handleDeleteRule(r.id)}
                                              okText="Delete"
                                              okButtonProps={{ danger: true }}
                                            >
                                              <Button
                                                danger
                                                type="text"
                                                className="glr-touch-btn"
                                                icon={<Trash2 size={14} />}
                                              >
                                                Delete
                                              </Button>
                                            </Popconfirm>
                                          </div>

                                          {statusMeta.nextAction && (
                                            <Button
                                              type="primary"
                                              className="glr-touch-btn glr-advance-btn"
                                              loading={advancingRuleId === r.id}
                                              onClick={() => handleAdvanceRule(r.id)}
                                            >
                                              {statusMeta.nextAction}
                                            </Button>
                                          )}
                                        </div>
                                      </article>
                                    );
                                  })}
                                </div>
                              </section>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                ),
              },
              {
                key: "docs",
                label: `Documents (${documents.length})`,
                children: (
                  <div className="glr-card">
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
                      scroll={{ x: 640 }}
                    />
                  </div>
                ),
              },
              {
                key: "elements",
                label: `Data Elements (${dataElements.length})`,
                children: (
                  <div className="glr-card">
                    <Table
                      rowKey={(el, idx) => el.id || String(idx)}
                      dataSource={dataElements}
                      columns={[
                        { title: "Data Element (Document.Element)", dataIndex: "id" },
                        { title: "Type", dataIndex: "type", width: 120 },
                        { title: "Unit", dataIndex: "unit", width: 100 },
                        { title: "Mapping Status", dataIndex: "mapping_status", width: 150 },
                      ]}
                      pagination={getTablePaginationProps("elements", dataElements.length)}
                      size="small"
                      scroll={{ x: 640 }}
                    />
                  </div>
                ),
              },
              {
                key: "rejected",
                label: `Rejected (${rejected.length})`,
                children: (
                  <div className="glr-card">
                    <Table
                      rowKey={(_, idx) => String(idx)}
                      dataSource={rejected}
                      columns={[
                        { title: "Title", dataIndex: "title" },
                        { title: "Reason", dataIndex: "reason" },
                        { title: "Page", dataIndex: "page", width: 90 },
                      ]}
                      pagination={getTablePaginationProps("rejected", rejected.length)}
                      size="small"
                      scroll={{ x: 640 }}
                    />
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* Edit Rule Side Drawer */}
      <Drawer
        title={`Edit Rule ${editingRule?.id || ""}`}
        open={!!editingRule}
        onClose={() => {
          if (!savingRule) {
            setEditError(null);
            setEditingRule(null);
          }
        }}
        width={560}
        footer={
          <div className="glr-drawer-footer">
            <Button
              onClick={() => {
                setEditError(null);
                setEditingRule(null);
              }}
              disabled={savingRule}
            >
              Cancel
            </Button>
            <Button type="primary" loading={savingRule} onClick={handleSaveRuleEdit}>
              Save (Resets to Draft)
            </Button>
          </div>
        }
      >
        {editError && (
          <Alert
            type="error"
            showIcon
            closable
            onClose={() => setEditError(null)}
            style={{ marginBottom: 14 }}
            message="Could Not Save Rule"
            description={editError}
          />
        )}
        <Form
          form={editForm}
          layout="vertical"
          className="glr-edit-form"
          onValuesChange={() => editError && setEditError(null)}
        >
          <div className="glr-form-section">
            <div className="glr-form-section-title">Plain-Language Rule</div>
            <Form.Item name="title" label="Title" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="category" label="Category">
              <Input placeholder="e.g. Credit, LTV / Collateral, Income" />
            </Form.Item>
            <Form.Item
              name="human_readable"
              label="Plain-Language Summary"
              rules={[{ required: true }]}
            >
              <Input.TextArea rows={3} />
            </Form.Item>
          </div>

          <div className="glr-form-section">
            <div className="glr-form-section-title">Conditions &amp; Outcome</div>
            <Form.Item name="applies_to" label="Applies To">
              <Input placeholder="e.g. Cash-Out Refinance, LTV > 75%" />
            </Form.Item>
            <Form.Item name="threshold" label="Requirement / Threshold">
              <Input placeholder="e.g. Representative FICO >= 680" />
            </Form.Item>
            <Form.Item name="if_it_fails" label="If It Fails">
              <Input placeholder="e.g. Refer to manual underwriting" />
            </Form.Item>
          </div>

          <div className="glr-form-section">
            <button
              type="button"
              className="glr-disclosure-btn"
              aria-expanded={showAdvancedDsl}
              onClick={() => setShowAdvancedDsl((prev) => !prev)}
            >
              {showAdvancedDsl ? (
                <ChevronDown size={15} aria-hidden="true" />
              ) : (
                <ChevronRight size={15} aria-hidden="true" />
              )}
              <span>Technical &amp; Automation Settings</span>
            </button>

            {showAdvancedDsl && (
              <div style={{ marginTop: 12 }}>
                <Form.Item
                  name="not_testable_reason"
                  label="Human-Only Reason (if not machine-testable)"
                >
                  <Input />
                </Form.Item>
                <Form.Item name="machine_json" label="Machine Rule (DSL JSON)">
                  <Input.TextArea
                    rows={6}
                    className="glr-dsl-textarea"
                    placeholder='Optional JSON tree, e.g. {"op": "lte", ...}'
                  />
                </Form.Item>
              </div>
            )}
          </div>
        </Form>
      </Drawer>

      {/* Delete Registry Confirmation Modal */}
      <ConfirmModal
        visible={deleteModalOpen}
        onConfirm={handleDeleteRegistry}
        onCancel={() => !deletingRegistry && setDeleteModalOpen(false)}
        title="Delete Rule Registry"
        message={`Are you sure you want to permanently delete "${displayName}" and all its associated evaluation runs?`}
        confirmText="Yes, Delete"
        cancelText="Cancel"
        danger={true}
        loading={deletingRegistry}
      />
    </div>
  );
}
