import React, { useState, useEffect, useRef } from "react";
import { Table, Button, Space, Modal, Spin, Tag, Input, Tooltip } from "antd";
import { useNavigate } from "react-router-dom";
import {
    Plus,
    Search,
    Trash2,
    Eye,
    FileText,
    FileSearch,
    GitCompare,
} from "../../components/common/LucideIcons";
import "./DashboardPage.css";
import { useAuth } from "../../context/AuthContext";
const ExcelPreviewModal = React.lazy(() => import("../../components/ExcelPreviewModal"));
import ConfirmModal from "../../components/ConfirmModal";
import { historyAPI, ingestAPI, compareAPI } from "../../services/api";
import { showToast } from "../../utils/toast";
import { DashboardSkeleton } from "../../components/common/SkeletonLoader";

const renderFileNames = (text) => {
    if (!text) return "-";
    const files = typeof text === 'string' ? text.split(',').map(f => f.trim()).filter(Boolean) : [text];
    return (
        <Space size={[4, 4]} wrap style={{ display: 'flex' }}>
            {files.map((file, idx) => (
                <Tag key={idx} className="file-tag">
                    <FileText size={11} />
                    <span>{file}</span>
                </Tag>
            ))}
        </Space>
    );
};

const DashboardPage = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const searchInputRef = useRef(null);
    const [activeTab, setActiveTab] = useState("ingest");
    const [activePill, setActivePill] = useState("all");
    const [ingestHistory, setIngestHistory] = useState([]);
    const [compareHistory, setCompareHistory] = useState([]);
    const [loading, setLoading] = useState(false);
    const [searchText, setSearchText] = useState("");
    const [debouncedSearchText, setDebouncedSearchText] = useState("");

    const [ingestTableParams, setIngestTableParams] = useState({
        pagination: { current: 1, pageSize: 10, total: 0 },
        sortField: null,
        sortOrder: null,
        filters: null,
    });

    const [compareTableParams, setCompareTableParams] = useState({
        pagination: { current: 1, pageSize: 10, total: 0 },
        sortField: null,
        sortOrder: null,
        filters: null,
    });

    // Debounce search text
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearchText(searchText);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchText]);

    // Preview modal state
    const [previewVisible, setPreviewVisible] = useState(false);
    const [previewData, setPreviewData] = useState([]);
    const [previewTitle, setPreviewTitle] = useState("");
    const [previewRecord, setPreviewRecord] = useState(null);

    // Delete confirmation modal state
    const [deleteModalVisible, setDeleteModalVisible] = useState(false);
    const [deleteAllModalVisible, setDeleteAllModalVisible] = useState(false);
    const [recordToDelete, setRecordToDelete] = useState(null);
    const [deleteLoading, setDeleteLoading] = useState(false);



    const fetchIngestHistory = React.useCallback(async () => {
        try {
            setLoading(true);
            const params = {
                page: ingestTableParams.pagination.current,
                pageSize: ingestTableParams.pagination.pageSize,
                search: debouncedSearchText,
                sortField: ingestTableParams.sortField,
                sortOrder: ingestTableParams.sortOrder,
                filters: ingestTableParams.filters ? JSON.stringify(ingestTableParams.filters) : undefined
            };
            const response = await historyAPI.getIngestHistory(params);
            setIngestHistory(response.data.items || []);
            setIngestTableParams(prev => ({
                ...prev,
                pagination: { ...prev.pagination, total: response.data.total }
            }));
        } catch (error) {
            console.error("Failed to fetch ingest history:", error);
        } finally {
            setLoading(false);
        }
    }, [ingestTableParams.pagination.current, ingestTableParams.pagination.pageSize, ingestTableParams.sortField, ingestTableParams.sortOrder, ingestTableParams.filters, debouncedSearchText]);

    const fetchCompareHistory = React.useCallback(async () => {
        try {
            setLoading(true);
            const params = {
                page: compareTableParams.pagination.current,
                pageSize: compareTableParams.pagination.pageSize,
                search: debouncedSearchText,
                sortField: compareTableParams.sortField,
                sortOrder: compareTableParams.sortOrder,
                filters: compareTableParams.filters ? JSON.stringify(compareTableParams.filters) : undefined
            };
            const response = await historyAPI.getCompareHistory(params);
            setCompareHistory(response.data.items || []);
            setCompareTableParams(prev => ({
                ...prev,
                pagination: { ...prev.pagination, total: response.data.total }
            }));
        } catch (error) {
            console.error("Failed to fetch compare history:", error);
        } finally {
            setLoading(false);
        }
    }, [compareTableParams.pagination.current, compareTableParams.pagination.pageSize, compareTableParams.sortField, compareTableParams.sortOrder, compareTableParams.filters, debouncedSearchText]);

    const handleIngestTableChange = (pagination, filters, sorter) => {
        setIngestTableParams({
            pagination,
            filters,
            sortField: sorter.field,
            sortOrder: sorter.order,
        });
    };

    const handleCompareTableChange = (pagination, filters, sorter) => {
        setCompareTableParams({
            pagination,
            filters,
            sortField: sorter.field,
            sortOrder: sorter.order,
        });
    };

    useEffect(() => {
        if (activeTab === "ingest") {
            fetchIngestHistory();
        } else {
            fetchCompareHistory();
        }
    }, [activeTab, fetchIngestHistory, fetchCompareHistory]);

    const handleView = React.useCallback((record) => {
        if (!record.preview_data || record.preview_data.length === 0) {
            showToast.warning("No preview data available for this record");
            return;
        }

        // Set title based on record type
        // Note: We use the *current* activeTab state here. 
        // If this handler closes over stale state, it might be an issue, but since activeTab is in dependency 
        // array (or we can derive from record structure), it should be fine.
        // Actually, safer to derive from record properties if possible, but simplicity first with correct deps.
        const isComparison = record.uploadedFile1 !== undefined;

        if (!isComparison) {
            const investor = record.investor || " - ";
            const version = record.version || " - ";
            setPreviewTitle(`${investor} - ${version}`);
        } else {
            const file1 = record.uploadedFile1 || " - ";
            const file2 = record.uploadedFile2 || " - ";
            setPreviewTitle(`${file1} vs ${file2}`);
        }

        setPreviewData(record.preview_data);
        setPreviewRecord(record);
        setPreviewVisible(true);
    }, []);

    const handleDownload = React.useCallback(() => {
        if (!previewRecord) return;

        try {
            if (activeTab === "ingest") {
                ingestAPI.downloadExcel(previewRecord.id);
            } else {
                compareAPI.downloadExcel(previewRecord.id);
            }
            showToast.success("Download started");
        } catch (error) {
            console.error("Download failed:", error);
            // Toast is handled by API interceptor
        }
    }, [activeTab, previewRecord]);

    const handleDelete = React.useCallback((record) => {
        setRecordToDelete(record);
        setDeleteModalVisible(true);
    }, []);

    const handleConfirmDelete = React.useCallback(async () => {
        if (!recordToDelete) return;

        const isIngest = activeTab === "ingest";

        try {
            setDeleteLoading(true);

            if (isIngest) {
                await historyAPI.deleteIngestHistory(recordToDelete.id);
            } else {
                await historyAPI.deleteCompareHistory(recordToDelete.id);
            }

            showToast.success("Record deleted successfully");

            // Refresh appropriate list
            if (isIngest) {
                fetchIngestHistory();
            } else {
                fetchCompareHistory();
            }

            // Close modal
            setDeleteModalVisible(false);
            setRecordToDelete(null);
        } catch (error) {
            console.error("Failed to delete record:", error);
            // Toast is handled by API interceptor
        } finally {
            setDeleteLoading(false);
        }
    }, [recordToDelete, activeTab, fetchIngestHistory, fetchCompareHistory]);

    const handleCancelDelete = React.useCallback(() => {
        setDeleteModalVisible(false);
        setRecordToDelete(null);
    }, []);

    const handleDeleteAll = React.useCallback(() => {
        if ((activeTab === "ingest" && ingestHistory.length === 0) ||
            (activeTab === "compare" && compareHistory.length === 0)) {
            showToast.info("No records to delete");
            return;
        }
        setDeleteAllModalVisible(true);
    }, [activeTab, ingestHistory.length, compareHistory.length]);

    const handleConfirmDeleteAll = React.useCallback(async () => {
        const isIngest = activeTab === "ingest";

        try {
            setDeleteLoading(true);

            if (isIngest) {
                await historyAPI.deleteAllIngestHistory();
            } else {
                await historyAPI.deleteAllCompareHistory();
            }

            showToast.success(`All ${isIngest ? "ingest" : "compare"} history deleted successfully`);

            // Refresh appropriate list
            if (isIngest) {
                fetchIngestHistory();
            } else {
                fetchCompareHistory();
            }

            // Close modal
            setDeleteAllModalVisible(false);
        } catch (error) {
            console.error("Failed to delete all records:", error);
            // Toast is handled by API interceptor
        } finally {
            setDeleteLoading(false);
        }
    }, [activeTab, fetchIngestHistory, fetchCompareHistory]);

    const ingestColumns = React.useMemo(() => [
        {
            title: "S.no",
            key: "index",
            width: 80,
            render: (text, record, index) => index + 1,
        },
        {
            title: "Investor",
            dataIndex: "investor",
            key: "investor",
            width: 150,
            render: (text) => text || " - ",
        },
        {
            title: "Version",
            dataIndex: "version",
            key: "version",
            width: 100,
            align: "center",
            render: (text) => {
                if (!text) return " - ";
                // Strip type suffix (e.g., "1_fulldoc" -> "1")
                return text.split('_')[0];
            },
        },
        {
            title: "Guideline Type",
            dataIndex: "guideline_type",
            key: "guideline_type",
            width: 120,
            render: renderFileNames,
        },
        {
            title: "Effective Date",
            dataIndex: "effective_date",
            key: "effective_date",
            width: 130,
            render: (date) => {
                if (!date) return "-";
                try {
                    return new Date(date).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                    });
                } catch {
                    return "-";
                }
            },
        },
        {
            title: "Expiry Date",
            dataIndex: "expiry_date",
            key: "expiry_date",
            width: 130,
            render: (date) => {
                if (!date) return "-";
                try {
                    return new Date(date).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                    });
                } catch {
                    return "-";
                }
            },
        },
        {
            title: "Program Type",
            dataIndex: "program_type",
            key: "program_type",
            width: 120,
            render: (text) => text || "-",
        },
        {
            title: "Page Range",
            dataIndex: "page_range",
            key: "page_range",
            width: 100,
            render: (text) => text || "All",
        },
        {
            title: "Uploaded File Name",
            dataIndex: "uploadedFile",
            key: "uploadedFile",
            render: renderFileNames,
        },
        {
            title: "Extracted File Name",
            dataIndex: "extractedFile",
            key: "extractedFile",
            render: renderFileNames,
        },
        {
            title: "Action",
            key: "actions",
            width: 130,
            fixed: 'right',
            render: (_, record) => (
                <div className="flex items-center gap-1.5">
                    <Tooltip title="View Details">
                        <button
                            type="button"
                            onClick={() => handleView(record)}
                            className="ld-table-action-link"
                        >
                            <Eye size={13} />
                            <span>View</span>
                        </button>
                    </Tooltip>
                    <span className="text-[#e0e0e0]">|</span>
                    <Tooltip title="Delete Record">
                        <button
                            type="button"
                            onClick={() => handleDelete(record)}
                            className="ld-table-action-link ld-table-action-link--danger"
                        >
                            <Trash2 size={13} />
                            <span>Delete</span>
                        </button>
                    </Tooltip>
                </div>
            ),
        },
    ], [renderFileNames, handleView, handleDelete]);
    const compareColumns = React.useMemo(() => [
        {
            title: "S.no",
            key: "index",
            width: 80,
            render: (text, record, index) => {
                const { current, pageSize } = compareTableParams.pagination;
                return (current - 1) * pageSize + index + 1;
            },
        },
        {
            title: "Investor",
            dataIndex: "investor",
            key: "investor",
            width: 150,
            render: (text) => text || " - ",
        },
        {
            title: "Version",
            dataIndex: "version",
            key: "version",
            width: 100,
            align: "center",
            render: (text) => {
                if (!text) return " - ";
                // Strip type suffix (e.g., "1_fulldoc" -> "1")
                return text.split('_')[0];
            },
        },
        {
            title: "File 1",
            dataIndex: "uploadedFile1",
            key: "uploadedFile1",
            render: renderFileNames,
        },
        {
            title: "File 2",
            dataIndex: "uploadedFile2",
            key: "uploadedFile2",
            render: renderFileNames,
        },
        {
            title: "Date",
            dataIndex: "created_at",
            key: "created_at",
            width: 200,
            render: (date) => {
                if (!date) return "-";
                return new Date(date).toLocaleString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                });
            },
        },
        {
            title: "Action",
            key: "actions",
            width: 130,
            fixed: 'right',
            render: (_, record) => (
                <div className="flex items-center gap-1.5">
                    <Tooltip title="View Details">
                        <button
                            type="button"
                            onClick={() => handleView(record)}
                            className="ld-table-action-link"
                        >
                            <Eye size={13} />
                            <span>View</span>
                        </button>
                    </Tooltip>
                    <span className="text-[#e0e0e0]">|</span>
                    <Tooltip title="Delete Record">
                        <button
                            type="button"
                            onClick={() => handleDelete(record)}
                            className="ld-table-action-link ld-table-action-link--danger"
                        >
                            <Trash2 size={13} />
                            <span>Delete</span>
                        </button>
                    </Tooltip>
                </div>
            ),
        },
    ], [handleView, handleDelete, compareTableParams.pagination]);

    // Also update ingestColumns S.no for pagination
    const ingestColumnsFixed = React.useMemo(() => [
        {
            title: "S.no",
            key: "index",
            width: 80,
            render: (text, record, index) => {
                const { current, pageSize } = ingestTableParams.pagination;
                return (current - 1) * pageSize + index + 1;
            },
        },
        ...ingestColumns.slice(1)
    ], [ingestColumns, ingestTableParams.pagination]);

    const ingestDataSource = ingestHistory;
    const compareDataSource = compareHistory;

    // Preview modal columns - dynamic based on data type
    const previewColumns = React.useMemo(() => {
        // For Ingest tab, ensure we filter out internal fields
        if (activeTab === "ingest") {
            if (!previewData) return null;

            // Handle both array and object/multi-tab formats
            const isArray = Array.isArray(previewData);
            const firstTabKey = !isArray ? Object.keys(previewData)[0] : null;
            const dataForKeys = isArray ? previewData[0] : (firstTabKey ? previewData[firstTabKey][0] : null);

            if (!dataForKeys) return null;

            const allKeys = Object.keys(dataForKeys);
            const hiddenColumns = ['Classification', 'Notes', '_verification', 'key', 'PPE_Field_Type', 'ppe_field_type', 's_no', 'sno', 'S.No', 's.no'];
            const visibleKeys = allKeys.filter(key => !hiddenColumns.includes(key));

            return visibleKeys.map(key => {
                // Rename Hard_Soft_Classification to PPE FIELD TYPE
                if (key.toLowerCase() === 'hard_soft_classification') {
                    return {
                        title: "PPE FIELD TYPE",
                        dataIndex: key,
                        key: key
                    };
                }
                return {
                    dataIndex: key,
                    key: key
                };
            });
        }

        // For Compare tab, we keep the specific columns
        return [
            {
                title: "PARAMETERS",
                dataIndex: "rule_id",
                key: "rule_id",
                width: 150,
            },
            {
                title: "Category",
                dataIndex: "category",
                key: "category",
                width: 180,
            },
            {
                title: "Sub Category",
                dataIndex: "sub_category",
                key: "sub_category",
                width: 180,
            },
            {
                title: previewRecord?.uploadedFile1 ? previewRecord.uploadedFile1.replace(/\.xlsx?$/, '') : "Guideline 1",
                dataIndex: "guideline_1",
                key: "guideline_1",
                width: 400,
            },
            {
                title: previewRecord?.uploadedFile2 ? previewRecord.uploadedFile2.replace(/\.xlsx?$/, '') : "Guideline 2",
                dataIndex: "guideline_2",
                key: "guideline_2",
                width: 400,
            },
            {
                title: "Comparison Notes",
                dataIndex: "comparison_notes",
                key: "comparison_notes",
                width: 250,
            },
        ];
    }, [activeTab, previewData, previewRecord]);

    // Ctrl+F shortcut to focus search box (Ratelock behavior)
    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
                e.preventDefault();
                searchInputRef.current?.focus();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    // Fetch initial count for the inactive tab too so KPI cards show accurate totals
    useEffect(() => {
        if (compareTableParams.pagination.total === 0) {
            historyAPI.getCompareHistory({ page: 1, pageSize: 1 }).then((res) => {
                setCompareTableParams((prev) => ({
                    ...prev,
                    pagination: { ...prev.pagination, total: res.data?.total || 0 },
                }));
            }).catch(() => {});
        }
    }, []);

    const ingestTotal = ingestTableParams.pagination.total || ingestHistory.length;
    const compareTotal = compareTableParams.pagination.total || compareHistory.length;

    const handlePillFilter = (pillKey, targetTab, searchQuery = "") => {
        setActivePill(pillKey);
        if (targetTab && targetTab !== activeTab) {
            setActiveTab(targetTab);
        }
        setSearchText(searchQuery);
    };

    if (loading && ingestHistory.length === 0 && compareHistory.length === 0) {
        return <DashboardSkeleton />;
    }

    return (
        <div className="dashboard-container">
            {/* 1. Page Header Row (Ratelock h2 + Primary CTA) */}
            <div className="ld-page-header-row">
                <h2 className="ld-font-jura text-[24px] font-bold leading-[32px] text-[#141414] m-0">
                    Dashboard for {user?.username || "User"}
                </h2>
                <div className="flex items-center gap-2.5">
                    <Button
                        type="default"
                        icon={<GitCompare size={14} />}
                        onClick={() => navigate("/compare")}
                    >
                        Compare Guidelines
                    </Button>
                    <Button
                        type="primary"
                        icon={<Plus size={14} />}
                        onClick={() => navigate("/ingest")}
                    >
                        New Guideline Ingest
                    </Button>
                </div>
            </div>

            {/* 2. KPI Stat Cards Row (Ratelock .ld-stat-card) */}
            <div className="ld-stat-cards-row">
                <button
                    type="button"
                    onClick={() => handlePillFilter("ingest", "ingest", "")}
                    className={`ld-stat-card ${activeTab === "ingest" ? "ld-stat-card--selected" : ""}`}
                    style={{ borderLeftColor: "#24a1dd" }}
                >
                    <div className="flex items-center gap-2.5">
                        <span
                            className="ld-stat-card__icon"
                            style={{ background: "#e9f6fc", color: "#1a729d" }}
                        >
                            <FileSearch size={15} />
                        </span>
                        <div>
                            <div className="ld-stat-card__title" style={{ color: "#1a729d" }}>
                                Ingested Guidelines
                            </div>
                            <div className="ld-stat-card__value">{ingestTotal}</div>
                        </div>
                    </div>
                    <div className="ld-stat-card__sub">Total Extractions</div>
                    {activeTab === "ingest" && (
                        <svg className="ld-stat-card__wave" width="70" height="36" viewBox="0 0 70 36" fill="none">
                            <path d="M0 36C18 18 38 30 70 4V36H0Z" fill="#ffffff" />
                        </svg>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => handlePillFilter("compare", "compare", "")}
                    className={`ld-stat-card ${activeTab === "compare" ? "ld-stat-card--selected" : ""}`}
                    style={{ borderLeftColor: "#6d28d9" }}
                >
                    <div className="flex items-center gap-2.5">
                        <span
                            className="ld-stat-card__icon"
                            style={{ background: "#ede9fe", color: "#6d28d9" }}
                        >
                            <GitCompare size={15} />
                        </span>
                        <div>
                            <div className="ld-stat-card__title" style={{ color: "#6d28d9" }}>
                                Compared Guidelines
                            </div>
                            <div className="ld-stat-card__value">{compareTotal}</div>
                        </div>
                    </div>
                    <div className="ld-stat-card__sub">Total Comparisons</div>
                    {activeTab === "compare" && (
                        <svg className="ld-stat-card__wave" width="70" height="36" viewBox="0 0 70 36" fill="none">
                            <path d="M0 36C18 18 38 30 70 4V36H0Z" fill="#ffffff" />
                        </svg>
                    )}
                </button>
            </div>

            {/* 3. Filter Pill Bar (Ratelock .ld-stat-pill) */}
            <div className="ld-filter-pills-row">
                <button
                    type="button"
                    onClick={() => handlePillFilter("all", activeTab, "")}
                    className={`ld-stat-pill ${activePill === "all" ? "ld-stat-pill--active" : ""}`}
                    style={{ borderColor: activePill === "all" ? "#1a729d" : "#24a1dd" }}
                >
                    <span>All</span>
                    <span
                        className="ld-stat-pill__badge"
                        style={{ background: activePill === "all" ? "#1a729d" : "#24a1dd" }}
                    >
                        {activeTab === "ingest" ? ingestTotal : compareTotal}
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => handlePillFilter("ingest", "ingest", "")}
                    className={`ld-stat-pill ${activeTab === "ingest" && activePill === "ingest" ? "ld-stat-pill--active" : ""}`}
                    style={{ borderColor: "#16a34a" }}
                >
                    <span>Ingest Guidelines</span>
                    <span className="ld-stat-pill__badge" style={{ background: "#16a34a" }}>
                        {ingestTotal}
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => handlePillFilter("compare", "compare", "")}
                    className={`ld-stat-pill ${activeTab === "compare" && activePill === "compare" ? "ld-stat-pill--active" : ""}`}
                    style={{ borderColor: "#6d28d9" }}
                >
                    <span>Compare Guidelines</span>
                    <span className="ld-stat-pill__badge" style={{ background: "#6d28d9" }}>
                        {compareTotal}
                    </span>
                </button>

                {activeTab === "ingest" && (
                    <>
                        <button
                            type="button"
                            onClick={() => handlePillFilter("fulldoc", "ingest", "fulldoc")}
                            className={`ld-stat-pill ${activePill === "fulldoc" ? "ld-stat-pill--active" : ""}`}
                            style={{ borderColor: "#0f766e" }}
                        >
                            <span>Full Doc</span>
                            <span className="ld-stat-pill__badge" style={{ background: "#0f766e" }}>
                                Filter
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handlePillFilter("dscr", "ingest", "dscr")}
                            className={`ld-stat-pill ${activePill === "dscr" ? "ld-stat-pill--active" : ""}`}
                            style={{ borderColor: "#2563eb" }}
                        >
                            <span>DSCR</span>
                            <span className="ld-stat-pill__badge" style={{ background: "#2563eb" }}>
                                Filter
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handlePillFilter("altdoc", "ingest", "altdoc")}
                            className={`ld-stat-pill ${activePill === "altdoc" ? "ld-stat-pill--active" : ""}`}
                            style={{ borderColor: "#ca8a04" }}
                        >
                            <span>Alt Doc</span>
                            <span className="ld-stat-pill__badge" style={{ background: "#ca8a04" }}>
                                Filter
                            </span>
                        </button>
                    </>
                )}
            </div>

            {/* 4. Table Toolbar (Section Title + Search... (Ctrl+F) + Delete All) */}
            <div className="ld-table-toolbar">
                <h3 className="ld-font-jura text-[16px] font-bold text-[#141414] m-0">
                    {activeTab === "ingest" ? "Ingest Guidelines History" : "Compare Guidelines History"}
                </h3>

                <div className="flex items-center gap-2.5">
                    <Input
                        ref={searchInputRef}
                        placeholder="Search... (Ctrl+F)"
                        prefix={<Search size={14} className="text-[rgba(48,48,48,0.55)]" />}
                        value={searchText}
                        onChange={(e) => {
                            setSearchText(e.target.value);
                            if (!e.target.value) setActivePill("all");
                        }}
                        allowClear
                        className="ld-search-box"
                    />
                    <Button
                        danger
                        icon={<Trash2 size={14} />}
                        onClick={handleDeleteAll}
                        disabled={activeTab === "ingest" ? ingestHistory.length === 0 : compareHistory.length === 0}
                    >
                        Delete All
                    </Button>
                </div>
            </div>

            {/* 5. Ratelock-Styled Data Table */}
            <div className="flex-1 overflow-hidden">
                {activeTab === "ingest" ? (
                    <Table
                        columns={ingestColumnsFixed}
                        dataSource={ingestDataSource}
                        rowKey="id"
                        pagination={{
                            ...ingestTableParams.pagination,
                            showSizeChanger: true,
                            showTotal: (total, range) => `${range[0]} - ${range[1]} of ${total} items`,
                        }}
                        onChange={handleIngestTableChange}
                        scroll={{ x: 'max-content', y: 'calc(100vh - 390px)' }}
                        className="history-table responsive-table"
                        loading={loading}
                    />
                ) : (
                    <Table
                        columns={compareColumns}
                        dataSource={compareDataSource}
                        rowKey="id"
                        pagination={{
                            ...compareTableParams.pagination,
                            showSizeChanger: true,
                            showTotal: (total, range) => `${range[0]} - ${range[1]} of ${total} items`,
                        }}
                        onChange={handleCompareTableChange}
                        scroll={{ x: 'max-content', y: 'calc(100vh - 390px)' }}
                        className="history-table responsive-table"
                        loading={loading}
                    />
                )}
            </div>

            {/* Preview Modal */}
            <React.Suspense fallback={<Modal open={previewVisible} footer={null} closable={false} centered><div className="p-10 text-center"><Spin size="large"><div style={{ padding: 30 }} /></Spin></div></Modal>}>
                <ExcelPreviewModal
                    visible={previewVisible}
                    onClose={() => setPreviewVisible(false)}
                    title={`Preview: ${previewTitle}`}
                    data={previewData}
                    columns={previewColumns}
                    showRowCount={false}
                    pageSize={20}
                    onDownload={handleDownload}
                    sessionId={previewRecord?.id}
                    isComparisonMode={activeTab === "compare"}
                    investor={previewRecord?.investor || ""}
                    version={previewRecord?.version || ""}
                />
            </React.Suspense>

            {/* Delete Confirmation Modal */}
            <ConfirmModal
                visible={deleteModalVisible}
                onConfirm={handleConfirmDelete}
                onCancel={handleCancelDelete}
                title="Delete Record"
                message={`Are you sure you want to permanently delete ${recordToDelete
                    ? activeTab === "ingest"
                        ? recordToDelete.uploadedFile
                        : recordToDelete.uploadedFile1
                    : "this record"
                    }?`}
                confirmText="Yes, Delete"
                cancelText="Cancel"
                danger={true}
                loading={deleteLoading}
            />

            {/* Delete All Confirmation Modal */}
            <ConfirmModal
                visible={deleteAllModalVisible}
                onConfirm={handleConfirmDeleteAll}
                onCancel={() => setDeleteAllModalVisible(false)}
                title="Delete All Records"
                message={`Are you sure you want to permanently delete ALL ${activeTab === "ingest" ? "ingest" : "comparison"} history? This action cannot be undone.`}
                confirmText="Yes, Delete All"
                cancelText="Cancel"
                danger={true}
                loading={deleteLoading}
            />


        </div>
    );
};

export default DashboardPage;
