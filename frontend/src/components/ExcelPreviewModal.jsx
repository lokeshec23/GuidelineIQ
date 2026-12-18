// src/components/ExcelPreviewModal.jsx

import React, { useState, useMemo, useEffect, useDeferredValue, memo, useCallback, useRef } from "react";
import {
    Modal,
    Button,
    Space,
    Input,
    Tooltip,
    Pagination,
    Tabs,
    Spin,
} from "antd";
import {
    FileExcelOutlined,
    DownloadOutlined,
    SearchOutlined,
    RobotOutlined,
    CloseOutlined,
    FilePdfOutlined,
    ArrowLeftOutlined,
    FullscreenOutlined,
    FullscreenExitOutlined,
    ExpandAltOutlined,
    ShrinkOutlined,
} from "@ant-design/icons";
const ChatInterface = React.lazy(() => import("./ChatInterface"));
const PdfViewerModal = React.lazy(() => import("./PdfViewerModal"));
import { API_BASE_URL, ingestAPI, compareAPI } from "../services/api";
import { useServerTable, paginateLocalData } from "../hooks/useServerTable";
import RateLockTable from "./RateLockTable/RateLockTable";
import "./ExcelPreviewModal.css";

const EMPTY_FILTERS = {};

export const ExcelPreviewContent = ({
    visible = true,
    onClose,
    onBack = null,
    asPage = false,
    onMetadataLoaded = null,
    title = "Extraction Results",
    data = [],
    columns = null,
    onDownload = null,
    downloadButtonText = "Download Excel",
    showRowCount = true,
    pageSize = 50,
    icon: IconComponent = FileExcelOutlined,
    iconColor = "text-green-600",
    iconBgColor = "bg-green-100",
    sessionId = null,
    isComparisonMode = false,
    investor = "",
    version = "",
}) => {
    const [searchText, setSearchText] = useState("");
    const deferredSearchText = useDeferredValue(searchText);
    const [searchExpanded, setSearchExpanded] = useState(false);
    const [filteredInfo, setFilteredInfo] = useState({});
    const [sortedInfo, setSortedInfo] = useState({});
    const [chatVisible, setChatVisible] = useState(false);
    const [pdfViewerVisible, setPdfViewerVisible] = useState(false);
    const [pdfTargetPage, setPdfTargetPage] = useState(null);
    const [activeTab, setActiveTab] = useState(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [currentPageSize, setCurrentPageSize] = useState(pageSize || 50);
    const [serverFilterOptions, setServerFilterOptions] = useState({});
    const [serverTabs, setServerTabs] = useState([]);
    const [serverFailed, setServerFailed] = useState(false);
    const [isFullView, setIsFullView] = useState(false);
    const [expandAllCells, setExpandAllCells] = useState(false);

    useEffect(() => {
        if (!isFullView) return;
        const handleKeyDown = (e) => {
            if (e.key === "Escape" && !pdfViewerVisible && !chatVisible) {
                setIsFullView(false);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isFullView, pdfViewerVisible, chatVisible]);

    const useServerMode = Boolean(sessionId) && !serverFailed;

    useEffect(() => {
        if (visible) {
            setServerFailed(false);
        }
    }, [visible, sessionId]);

    const fetchServerPreview = useCallback(async (queryParams) => {
        const apiParams = {
            ...queryParams,
            paginate: true,
            tab: activeTab || undefined,
        };
        try {
            const res = isComparisonMode
                ? await compareAPI.getPreview(sessionId, apiParams)
                : await ingestAPI.getPreview(sessionId, apiParams);
            return res;
        } catch (err) {
            // Fall back to local data prop if available
            if (data && ((Array.isArray(data) && data.length > 0) || (!Array.isArray(data) && Object.keys(data).length > 0))) {
                setServerFailed(true);
            }
            throw err;
        }
    }, [sessionId, isComparisonMode, activeTab, data]);

    const serverTable = useServerTable({
        fetchFn: fetchServerPreview,
        defaultPageSize: pageSize || 50,
        pageSizeOptions: ["10", "20", "50", "100", "200"],
        enabled: Boolean(visible && useServerMode),
        deps: [visible, sessionId, isComparisonMode, activeTab],
        onDataLoaded: (payload) => {
            if (payload?.filter_options) {
                setServerFilterOptions(payload.filter_options);
            }
            if (Array.isArray(payload?.tabs) && payload.tabs.length > 0) {
                setServerTabs(payload.tabs);
                if (!activeTab) {
                    setActiveTab(payload.activeTab || payload.tabs[0]);
                }
            }
            onMetadataLoaded?.(payload);
        },
    });

    // Determine if we have multiple tabs
    const isMultiTab = useMemo(() => {
        if (useServerMode && serverTabs.length > 0) return true;
        return !Array.isArray(data) && data !== null && typeof data === 'object';
    }, [data, useServerMode, serverTabs]);

    // Get list of tab keys
    const tabKeys = useMemo(() => {
        if (useServerMode && serverTabs.length > 0) return serverTabs;
        if (isMultiTab) return Object.keys(data);
        return [];
    }, [isMultiTab, data, useServerMode, serverTabs]);

    // Set initial active tab
    useEffect(() => {
        if (isMultiTab && tabKeys.length > 0 && !activeTab) {
            setActiveTab(tabKeys[0]);
        }
    }, [isMultiTab, tabKeys, activeTab]);

    // Current local data (used in local fallback mode & width calculation)
    const currentData = useMemo(() => {
        if (useServerMode) {
            return serverTable.data || [];
        }
        if (isMultiTab) {
            return data[activeTab] || [];
        }
        return data || [];
    }, [useServerMode, serverTable.data, isMultiTab, data, activeTab]);

    const tableData = useMemo(() => {
        if (!Array.isArray(currentData)) return [];
        return currentData.map((item, idx) => ({ key: idx, ...item }));
    }, [currentData]);

    // Local generic pagination/filter/sort/search (only when not in server mode)
    const localFilteredTotalResult = useMemo(() => {
        if (useServerMode) return { items: [], total: serverTable.total };
        return paginateLocalData(tableData, {
            page: currentPage,
            pageSize: currentPageSize,
            search: deferredSearchText,
            filters: filteredInfo,
            sortField: sortedInfo?.columnKey || sortedInfo?.field,
            sortOrder: sortedInfo?.order,
        });
    }, [useServerMode, serverTable.total, tableData, currentPage, currentPageSize, deferredSearchText, filteredInfo, sortedInfo]);

    const paginatedData = useMemo(() => {
        if (useServerMode) {
            return (serverTable.data || []).map((item, idx) => ({ key: idx, ...item }));
        }
        return localFilteredTotalResult.items;
    }, [useServerMode, serverTable.data, localFilteredTotalResult.items]);

    const totalRowCount = useServerMode ? serverTable.total : localFilteredTotalResult.total;
    const effectivePage = useServerMode ? serverTable.tableParams.pagination.current : currentPage;
    const effectivePageSize = useServerMode ? serverTable.tableParams.pagination.pageSize : currentPageSize;
    const effectiveFilters = useServerMode ? (serverTable.tableParams.filters || EMPTY_FILTERS) : filteredInfo;
    const effectiveSortField = useServerMode ? serverTable.tableParams.sortField : (sortedInfo?.columnKey || sortedInfo?.field);
    const effectiveSortOrder = useServerMode ? serverTable.tableParams.sortOrder : sortedInfo?.order;

    // Compute cascading filter options in local mode (server mode uses serverFilterOptions from paginate_list)
    const localFilterOptions = useMemo(() => {
        if (useServerMode || !Array.isArray(tableData) || tableData.length === 0) return {};
        const keys = [];
        const seenKeys = new Set();
        tableData.forEach((row) => {
            if (row && typeof row === "object") {
                Object.keys(row).forEach((k) => {
                    if (k !== "key" && !seenKeys.has(k)) {
                        seenKeys.add(k);
                        keys.push(k);
                    }
                });
            }
        });
        const active = filteredInfo && typeof filteredInfo === "object" ? filteredInfo : {};
        const map = {};
        keys.forEach((colKey) => {
            const otherFilters = { ...active };
            delete otherFilters[colKey];
            const relevant = paginateLocalData(tableData, {
                page: 1,
                pageSize: tableData.length || 1,
                search: deferredSearchText,
                filters: otherFilters,
            }).items;
            const set = new Set();
            let hasBlank = false;
            relevant.forEach((row) => {
                const raw = row[colKey];
                if (Array.isArray(raw)) {
                    if (raw.length === 0) hasBlank = true;
                    else raw.forEach((item) => {
                        if (item === null || item === undefined || String(item).trim() === "") hasBlank = true;
                        else set.add(String(item).trim());
                    });
                } else if (raw === null || raw === undefined || String(raw).trim() === "") {
                    hasBlank = true;
                } else {
                    set.add(String(raw).trim());
                }
            });
            const list = Array.from(set).sort((a, b) =>
                a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
            );
            if (hasBlank) list.push("(Blank)");
            map[colKey] = list;
        });
        return map;
    }, [useServerMode, tableData, filteredInfo, deferredSearchText]);

    const effectiveFilterOptions = useServerMode ? serverFilterOptions : localFilterOptions;

    // Reset page on filter/sort change or tab change
    useEffect(() => {
        if (useServerMode) {
            serverTable.setPage(1);
        } else {
            setCurrentPage(1);
        }
    }, [searchText, filteredInfo, sortedInfo, activeTab]);

    // Clear column filters when switching sheet tabs so filters from one sheet don't leak into another
    const prevTabRef = useRef(activeTab);
    useEffect(() => {
        if (prevTabRef.current && activeTab && prevTabRef.current !== activeTab) {
            if (useServerMode) {
                serverTable.setTableParams((prev) => ({
                    ...prev,
                    pagination: { ...prev.pagination, current: 1 },
                    filters: null,
                }));
            } else {
                setFilteredInfo({});
                setCurrentPage(1);
            }
        }
        prevTabRef.current = activeTab;
    }, [activeTab, useServerMode]);

    // ✅ Dynamic "Prefit" Width Calculation
    const calculatedWidths = useMemo(() => {
        if (!currentData || currentData.length === 0) return {};

        const widths = {};
        const sampleData = currentData.slice(0, 100); // Check first 100 rows for performance

        // Initialize with header title widths
        const tempColumns = columns ? columns.map(c => c.dataIndex) : (currentData[0] ? Object.keys(currentData[0]) : []);

        tempColumns.forEach(key => {
            const displayTitle = key.replace(/_/g, " ").toUpperCase();
            widths[key] = Math.max(120, Math.min(240, displayTitle.length * 9 + 48));
        });

        // Update based on content
        sampleData.forEach(row => {
            tempColumns.forEach(key => {
                const val = String(row[key] || "");
                const lowerKey = String(key).toLowerCase();
                const isLongTextCol =
                    lowerKey.includes("guideline") ||
                    lowerKey.includes("note") ||
                    lowerKey.includes("summary") ||
                    lowerKey.includes("description") ||
                    lowerKey.includes("requirement") ||
                    lowerKey.includes("detail") ||
                    val.length > 100;

                const maxCap = isLongTextCol ? 420 : 320;
                const contentWidth = Math.min(maxCap, val.length * 7.5 + 40);
                if (contentWidth > widths[key]) {
                    widths[key] = contentWidth;
                }
            });
        });

        // Specific overrides for consistency and balanced proportions
        if (widths.page_number) widths.page_number = 115;
        if (widths.pdf_link) widths.pdf_link = 140;
        if (widths.s_no || widths.sno) widths.s_no = widths.sno = 70;
        if (widths.hard_soft_classification) widths.hard_soft_classification = 145;
        if (widths.ppe_field_type) widths.ppe_field_type = 145;
        if (widths.guideline_1) widths.guideline_1 = Math.max(widths.guideline_1, 360);
        if (widths.guideline_2) widths.guideline_2 = Math.max(widths.guideline_2, 360);
        if (widths.comparison_notes) widths.comparison_notes = Math.max(widths.comparison_notes, 300);

        return widths;
    }, [currentData, columns]);

    const columnsMemo = useMemo(() => {
        const generateColumn = (key, customTitle = null, customWidth = null) => {
            const prefitWidth = calculatedWidths[key] || 250;
            const currentWidth = customWidth || prefitWidth;

            let displayTitle = customTitle;
            if (!displayTitle) {
                if (key === "rule_id" || key.trim().toLowerCase() === "dscr_parameters" || key.trim().toLowerCase() === "dscr parameters") {
                    displayTitle = "PARAMETERS";
                } else {
                    displayTitle = key.replace(/_/g, " ").toUpperCase();
                }
            }

            return {
                title: displayTitle,
                dataIndex: key,
                key,
                width: currentWidth,
                className: "antd-excel-column",
                sorter: true,
                sortOrder:
                    effectiveSortField === key ? effectiveSortOrder : null,
                render: (text, record) => {
                    const isPdfLink = key === "pdf_link" || (typeof text === 'string' && text.includes(".pdf"));
                    const isPageNumber = key === "page_number";

                    if (isPdfLink && text) {
                        return (
                            <Button
                                type="link"
                                icon={<FilePdfOutlined />}
                                onClick={() => {
                                    setPdfTargetPage(record.page_number || 1);
                                    setPdfViewerVisible(true);
                                }}
                                className="p-0 h-auto text-red-500 hover:text-red-600"
                            >
                                View Evidence
                            </Button>
                        );
                    }

                    if (isPageNumber && text) {
                        return (
                            <span
                                className="preview-page-pill"
                                onClick={() => {
                                    const pageStr = String(text || "");
                                    let pageNum = null;
                                    if (pageStr && pageStr !== "N/A") {
                                        if (pageStr.includes("-")) {
                                            pageNum = parseInt(pageStr.split("-")[0]);
                                        } else {
                                            pageNum = parseInt(pageStr);
                                        }
                                    }
                                    if (pageNum && !isNaN(pageNum)) {
                                        setPdfTargetPage(pageNum);
                                        setPdfViewerVisible(true);
                                    }
                                }}
                            >
                                Page {text}
                            </span>
                        );
                    }

                    return (
                        <PreviewCell
                            colKey={key}
                            value={text}
                            expandAll={expandAllCells}
                        />
                    );
                },
            };
        };

        // Serial number column
        const serialNumberColumn = {
            title: <span className="font-semibold">S.NO</span>,
            dataIndex: "sno",
            key: "sno",
            width: 70,
            align: "center",
            fixed: "left",
            render: (text, record, index) => {
                const rowNumber = (effectivePage - 1) * effectivePageSize + index + 1;
                return (
                    <div className="preview-cell-sno">
                        {rowNumber}
                    </div>
                );
            },
        };

        let dataColumns = [];
        const duplicateSNoKeys = ["s_no", "sno", "s.no", "s. no"];
        if (columns) {
            const filteredColumns = columns.filter(col => !duplicateSNoKeys.includes(String(col.dataIndex || '').toLowerCase()));
            dataColumns = filteredColumns.map((col) => generateColumn(col.dataIndex, col.title, col.width));
        } else if (currentData.length > 0) {
            const filteredKeys = Object.keys(currentData[0]).filter(key => !duplicateSNoKeys.includes(key.toLowerCase()));
            dataColumns = filteredKeys.map((key) => generateColumn(key));
        }

        return [serialNumberColumn, ...dataColumns];
    }, [currentData, columns, effectiveSortField, effectiveSortOrder, calculatedWidths, effectivePage, effectivePageSize, expandAllCells]);

    const handleTableChange = (pagination, filters, sorter) => {
        if (useServerMode) {
            serverTable.handleTableChange(
                { current: 1, pageSize: effectivePageSize },
                filters,
                sorter
            );
        } else {
            setFilteredInfo(filters);
            setSortedInfo(sorter);
        }
    };

    const clearFilters = () => {
        if (useServerMode) {
            serverTable.resetTable();
        } else {
            setFilteredInfo({});
            setSortedInfo({});
            setSearchText("");
        }
        setSearchExpanded(false);
    };

    const startRow = totalRowCount === 0 ? 0 : (effectivePage - 1) * effectivePageSize + 1;
    const endRow = Math.min(effectivePage * effectivePageSize, totalRowCount);

    const previewBody = (
        <>
            <div className="flex justify-between items-center px-5 py-3 border-b border-[var(--ld-gray-border)] bg-[var(--ld-surface)] relative">
                <div className="flex items-center gap-3">
                    {asPage && onBack && (
                        <Button
                            icon={<ArrowLeftOutlined />}
                            onClick={onBack}
                        >
                            Back
                        </Button>
                    )}
                    <div className="bg-[var(--ld-green-bg)] p-2 rounded-lg border border-[var(--ld-green-border)]">
                        <IconComponent className="text-[var(--ld-green)] text-lg" />
                    </div>
                    <div className="flex items-center gap-2.5">
                        <h3 className="font-semibold text-base text-[var(--ld-gray-dark)] m-0">
                            {title}
                        </h3>
                        {showRowCount && totalRowCount > 0 && (
                            <span className="text-xs font-medium bg-[var(--ld-gray-bg)] text-[var(--ld-gray-muted)] px-2.5 py-0.5 rounded-full border border-[var(--ld-gray-border)]">
                                {`${totalRowCount} row${totalRowCount === 1 ? "" : "s"}`}
                            </span>
                        )}
                    </div>
                </div>
                <Space>
                    {sessionId && !isComparisonMode && (
                        <Button
                            icon={<FilePdfOutlined />}
                            onClick={() => setPdfViewerVisible(true)}
                        >
                            View PDF
                        </Button>
                    )}
                    {onDownload && (
                        <Button
                            type="primary"
                            icon={<DownloadOutlined />}
                            onClick={() => {
                                if (isMultiTab) {
                                    onDownload(activeTab);
                                } else {
                                    onDownload();
                                }
                            }}
                        >
                            {isMultiTab ? `Download ${activeTab}` : downloadButtonText}
                        </Button>
                    )}
                    {asPage && (
                        <Button
                            icon={isFullView ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                            onClick={() => setIsFullView((prev) => !prev)}
                        >
                            {isFullView ? "Exit Full View" : "Full View"}
                        </Button>
                    )}
                    {!asPage && onClose && (
                        <Button onClick={onClose} icon={<CloseOutlined />}>
                            Close
                        </Button>
                    )}
                </Space>
            </div>

                <div className="px-5 py-2 bg-[var(--ld-surface-elevated)] border-b border-[var(--ld-gray-border)] flex flex-wrap items-center gap-2.5">
                    {!searchExpanded ? (
                        <Button
                            icon={<SearchOutlined />}
                            onClick={() => setSearchExpanded(true)}
                            size="middle"
                            title="Search"
                        >
                            Search
                        </Button>
                    ) : (
                        <SearchInput
                            onSearch={(val) => {
                                if (useServerMode) {
                                    serverTable.setSearchText(val);
                                } else {
                                    setSearchText(val);
                                }
                            }}
                        />
                    )}
                    <Button onClick={clearFilters} size="small">
                        Clear Filters
                    </Button>
                    <Tooltip title={expandAllCells ? "Collapse long cell text to 5 lines" : "Expand all long cell text"}>
                        <Button
                            size="small"
                            icon={expandAllCells ? <ShrinkOutlined /> : <ExpandAltOutlined />}
                            onClick={() => setExpandAllCells((prev) => !prev)}
                            type={expandAllCells ? "primary" : "default"}
                        >
                            {expandAllCells ? "Compact Cells" : "Expand All Cells"}
                        </Button>
                    </Tooltip>
                    {!showRowCount && (
                        <span className="text-xs font-medium text-[var(--ld-gray-muted)] ml-1">
                            {`${totalRowCount} row${totalRowCount === 1 ? "" : "s"}`}
                        </span>
                    )}
                    {isMultiTab && (
                        <div className="ml-auto" style={{ marginBottom: '-6px' }}>
                            <Tabs
                                activeKey={activeTab}
                                onChange={setActiveTab}
                                size="small"
                                className="excel-preview-tabs"
                                items={tabKeys.map(key => ({
                                    key: key,
                                    label: (
                                        <span className="flex items-center gap-1.5 px-2">
                                            <FileExcelOutlined style={{ color: 'var(--ld-green)' }} />
                                            <span className="font-medium">
                                                {`${investor.replace(/ /g, '_')}_${version.replace(/ /g, '_')}_${key.replace(/ /g, '')}`}
                                            </span>
                                            <span className="text-[10px] bg-[var(--ld-gray-bg)] text-[var(--ld-gray)] px-1.5 rounded-full border border-[var(--ld-gray-border)]">
                                                {data[key]?.length || 0}
                                            </span>
                                        </span>
                                    )
                                }))}
                            />
                        </div>
                    )}
                </div>

                <div
                    className="p-3 pb-2 bg-[var(--ld-body-bg)] relative flex flex-col min-h-0"
                    style={{ flex: 1, overflow: "hidden" }}
                >
                    <div
                        className="flex-1 min-h-0"
                        style={{
                            overflow: "hidden", // Let the table handle its own internal scrolling
                            display: "flex",
                            flexDirection: "column",
                            width: "100%",
                        }}
                    >
                        <OptimizedTable
                            columns={columnsMemo}
                            dataSource={paginatedData}
                            onChange={handleTableChange}
                            loading={useServerMode ? serverTable.loading : false}
                            externalFilters={effectiveFilters}
                            serverFilterOptions={effectiveFilterOptions}
                            asPage={asPage}
                            isFullView={isFullView}
                        />
                    </div>

                    <div className="flex justify-between items-center pt-2.5 px-1 gap-4">
                        <span className="text-xs text-[var(--ld-gray-muted)] font-medium">
                            {totalRowCount > 0
                                ? `Showing ${startRow}–${endRow} of ${totalRowCount}`
                                : "No matching records"}
                        </span>

                        <div className="flex items-center gap-4">
                            <Pagination
                                current={effectivePage}
                                pageSize={effectivePageSize}
                                total={totalRowCount}
                                showSizeChanger
                                pageSizeOptions={["10", "20", "50", "100", "200"]}
                                locale={{ items_per_page: "" }}
                                onChange={(page, size) => {
                                    if (useServerMode) {
                                        serverTable.setPage(page, size);
                                    } else {
                                        setCurrentPage(page);
                                        setCurrentPageSize(size);
                                    }
                                }}
                            />

                            <Tooltip title="Ask AI about this data">
                                <Button
                                    type="primary"
                                    shape="circle"
                                    icon={<RobotOutlined />}
                                    size="large"
                                    onClick={() => setChatVisible(true)}
                                    className="shadow-lg"
                                    style={{
                                        backgroundColor: "#0EA5E9",
                                        borderColor: "#0EA5E9",
                                    }}
                                />
                            </Tooltip>
                        </div>
                    </div>
                </div>
        </>
    );

    return (
        <>
            {asPage ? (
                <div
                    className={
                        isFullView
                            ? "fixed inset-0 z-50 flex flex-col bg-[var(--ld-surface)] overflow-hidden"
                            : "flex flex-col bg-[var(--ld-surface)] rounded-lg border border-[var(--ld-gray-border)] overflow-hidden shadow-sm"
                    }
                    style={isFullView ? { height: "100vh" } : { height: "calc(100vh - 110px)" }}
                >
                    {previewBody}
                </div>
            ) : (
                <Modal
                    open={visible}
                    footer={null}
                    width="95vw"
                    centered
                    closable={false}
                    style={{
                        paddingBottom: 0,
                        maxWidth: "calc(100vw - 40px)",
                    }}
                    bodyStyle={{
                        height: "90vh",
                        padding: 0,
                        display: "flex",
                        flexDirection: "column",
                    }}
                    onCancel={onClose}
                >
                    {previewBody}
                </Modal>
            )}

            {/* Blur when chat is open */}
            {visible && chatVisible && (
                <div
                    className="fixed inset-0 backdrop-blur-sm z-[1040]"
                    onClick={() => setChatVisible(false)}
                />
            )}

            {/* Chat Dialog */}
            {visible && chatVisible && (
                <React.Suspense fallback={<div className="fixed bottom-6 right-6 z-[1050]"><Spin tip="Loading chat..." /></div>}>
                    <ChatInterface
                        visible={true}
                        onClose={() => setChatVisible(false)}
                        data={data}
                        sessionId={sessionId}
                        isComparisonMode={isComparisonMode}
                        onOpenPdf={() => setPdfViewerVisible(true)}
                    />
                </React.Suspense>
            )}

            {/* PDF Viewer Modal */}
            {sessionId && (
                <React.Suspense fallback={<Modal open={pdfViewerVisible} footer={null} closable={false} centered><div className="p-10 text-center"><Spin size="large" tip="Loading PDF Viewer..." /></div></Modal>}>
                    <PdfViewerModal
                        visible={pdfViewerVisible}
                        onClose={() => {
                            setPdfViewerVisible(false);
                            setPdfTargetPage(null);
                        }}
                        sessionId={sessionId}
                        title="PDF Document"
                        initialPage={pdfTargetPage}
                        initialFileIndex={0}
                    />
                </React.Suspense>
            )}
        </>
    );
};

// Sub-component to format and clamp/expand individual preview cells cleanly
const BULLET_LINE_RE = /^\s*(?:[-•*]|\d+[.)])\s+/;

const PreviewCell = memo(({ colKey, value, expandAll = false }) => {
    const [expanded, setExpanded] = useState(false);

    if (value === null || value === undefined) {
        return <span className="preview-cell-empty">—</span>;
    }

    const raw = String(value).trim();
    if (!raw || raw === "-" || raw === "—") {
        return <span className="preview-cell-empty">—</span>;
    }

    const lowerKey = String(colKey || "").toLowerCase();

    // PPE Field Type badge (Hard / Soft)
    if (lowerKey === "hard_soft_classification" || lowerKey === "ppe_field_type") {
        const lowerVal = raw.toLowerCase();
        const badgeClass = lowerVal.includes("hard")
            ? "preview-cell-badge--hard"
            : lowerVal.includes("soft")
            ? "preview-cell-badge--soft"
            : "preview-cell-badge--neutral";
        return <span className={`preview-cell-badge ${badgeClass}`}>{raw}</span>;
    }

    // Comparison / Match status badge
    if (
        lowerKey === "status" ||
        lowerKey === "match_status" ||
        lowerKey === "comparison_status" ||
        lowerKey === "change_type" ||
        lowerKey === "diff_status"
    ) {
        const lowerVal = raw.toLowerCase();
        let badgeClass = "preview-cell-badge--neutral";
        if (lowerVal.includes("match") || lowerVal === "same" || lowerVal.includes("unchanged") || lowerVal.includes("no change")) {
            badgeClass = "preview-cell-badge--match";
        } else if (lowerVal.includes("diff") || lowerVal.includes("modif") || lowerVal.includes("chang") || lowerVal.includes("mismatch")) {
            badgeClass = "preview-cell-badge--diff";
        } else if (lowerVal.includes("add") || lowerVal.includes("new")) {
            badgeClass = "preview-cell-badge--added";
        } else if (lowerVal.includes("remov") || lowerVal.includes("delet") || lowerVal.includes("miss")) {
            badgeClass = "preview-cell-badge--hard";
        }
        return <span className={`preview-cell-badge ${badgeClass}`}>{raw}</span>;
    }

    // Parameter / Rule ID emphasis
    if (
        lowerKey === "rule_id" ||
        lowerKey === "dscr_parameters" ||
        lowerKey === "dscr parameters" ||
        lowerKey === "parameter" ||
        lowerKey === "rule_name"
    ) {
        return <div className="preview-cell-param">{raw}</div>;
    }

    // Category / Sub-Category
    if (lowerKey === "category" || lowerKey === "sub_category") {
        return <div className="preview-cell-category">{raw}</div>;
    }

    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const bulletLines = lines.filter((l) => BULLET_LINE_RE.test(l));
    const isBulletList = lines.length >= 2 && bulletLines.length >= Math.ceil(lines.length * 0.6);
    const isLong = raw.length > 260 || lines.length > 5;
    const isExpanded = expandAll || expanded;
    const isNotesCol = lowerKey.includes("note");

    const content = isBulletList ? (
        <ul className={`preview-cell-bullets ${!isExpanded && isLong ? "preview-cell-bullets--clamped" : ""}`}>
            {lines.map((line, i) => (
                <li key={i}>{line.replace(BULLET_LINE_RE, "")}</li>
            ))}
        </ul>
    ) : (
        <div className={`preview-cell-text ${!isExpanded && isLong ? "preview-cell-text--clamped" : ""}`}>
            {raw}
        </div>
    );

    return (
        <div className={isNotesCol ? "preview-cell-notes" : undefined}>
            {content}
            {!expandAll && isLong && (
                <button
                    type="button"
                    className="preview-cell-expand-btn"
                    onClick={() => setExpanded((prev) => !prev)}
                >
                    {expanded ? "Show less" : "Show more"}
                </button>
            )}
        </div>
    );
});

// Sub-component to isolate search state and prevent re-rendering the whole Modal on every keystroke
const SearchInput = memo(({ onSearch }) => {
    const [innerValue, setInnerValue] = useState("");

    const handleChange = (e) => {
        const val = e.target.value;
        setInnerValue(val);
        onSearch(val);
    };

    return (
        <Input
            placeholder="Search in results..."
            prefix={<SearchOutlined className="text-[var(--ld-gray-muted)]" />}
            value={innerValue}
            onChange={handleChange}
            className="bg-[var(--ld-surface-elevated)] border border-[var(--ld-gray-border)] rounded-md h-8 w-64"
            allowClear
        />
    );
});

// Memoized Table to prevent re-renders unless data or columns actually change
const OptimizedTable = memo(({ loading, dataSource, columns, onChange, externalFilters, serverFilterOptions, asPage = false, isFullView = false }) => {
    const scrollY = isFullView
        ? "calc(100vh - 245px)"
        : asPage
        ? "calc(100vh - 355px)"
        : "calc(90vh - 235px)";

    return (
        <RateLockTable
            tableId="excel_preview_modal"
            columns={columns}
            dataSource={dataSource}
            rowKey="key"
            pagination={false}
            showPaginationBar={false}
            serverSide={true}
            externalFilters={externalFilters}
            serverFilterOptions={serverFilterOptions}
            onChange={onChange}
            loading={loading}
            scroll={{ x: "max-content", y: scrollY }}
            className="antd-excel-preview-table"
            rowClassName={() => "antd-excel-row"}
            size="small"
        />
    );
});

const ExcelPreviewModal = (props) => {
    return <ExcelPreviewContent {...props} asPage={false} />;
};

export default ExcelPreviewModal;
