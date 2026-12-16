// src/components/ExcelPreviewModal.jsx

import React, { useState, useMemo, useEffect, useDeferredValue, memo, useCallback } from "react";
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
} from "@ant-design/icons";
const ChatInterface = React.lazy(() => import("./ChatInterface"));
const PdfViewerModal = React.lazy(() => import("./PdfViewerModal"));
import { API_BASE_URL, ingestAPI, compareAPI } from "../services/api";
import { useServerTable, paginateLocalData } from "../hooks/useServerTable";
import RateLockTable from "./RateLockTable/RateLockTable";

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
    const effectiveFilters = useServerMode ? (serverTable.tableParams.filters || {}) : filteredInfo;
    const effectiveSortField = useServerMode ? serverTable.tableParams.sortField : (sortedInfo?.columnKey || sortedInfo?.field);
    const effectiveSortOrder = useServerMode ? serverTable.tableParams.sortOrder : sortedInfo?.order;

    // Reset page on filter/sort change or tab change
    useEffect(() => {
        if (useServerMode) {
            serverTable.setPage(1);
        } else {
            setCurrentPage(1);
        }
    }, [searchText, filteredInfo, sortedInfo, activeTab]);

    const getColumnFilters = (dataIndex) => {
        const values = useServerMode && serverFilterOptions[dataIndex]
            ? serverFilterOptions[dataIndex]
            : [...new Set(tableData.map((item) => item[dataIndex]))];
        return values
            .filter((val) => val !== null && val !== undefined && val !== "")
            .map((val) => ({
                text:
                    String(val).substring(0, 50) +
                    (String(val).length > 50 ? "..." : ""),
                value: val,
            }));
    };

    // ✅ Dynamic "Prefit" Width Calculation
    const calculatedWidths = useMemo(() => {
        if (!currentData || currentData.length === 0) return {};

        const widths = {};
        const sampleData = currentData.slice(0, 100); // Check first 100 rows for performance

        // Initialize with header title widths
        const tempColumns = columns ? columns.map(c => c.dataIndex) : (currentData[0] ? Object.keys(currentData[0]) : []);

        tempColumns.forEach(key => {
            // Start with a base width for the header text
            const displayTitle = key.replace(/_/g, " ").toUpperCase();
            widths[key] = Math.max(100, displayTitle.length * 10 + 40);
        });

        // Update based on content
        sampleData.forEach(row => {
            tempColumns.forEach(key => {
                const val = String(row[key] || "");
                // Estimation: 8px per character for average font size, capped at 500
                const contentWidth = Math.min(500, val.length * 8 + 30);
                if (contentWidth > widths[key]) {
                    widths[key] = contentWidth;
                }
            });
        });

        // Specific overrides for consistency
        if (widths.page_number) widths.page_number = 120;
        if (widths.s_no || widths.sno) widths.s_no = widths.sno = 80;

        return widths;
    }, [data, columns]);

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
                filterOptions: getColumnFilters(key).map((f) => f.value),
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
                                className="cursor-pointer text-blue-500 hover:text-blue-600 hover:underline font-medium"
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
                        <div className="antd-cell-content" title={String(text || "")}>
                            {text || "-"}
                        </div>
                    );
                },
            };
        };

        // Serial number column
        const serialNumberColumn = {
            title: <span className="font-bold">S.NO</span>,
            dataIndex: "sno",
            key: "sno",
            width: 80,
            align: "center",
            fixed: "left",
            render: (text, record, index) => {
                const rowNumber = (effectivePage - 1) * effectivePageSize + index + 1;
                return (
                    <div className="text-center font-medium">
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
    }, [currentData, columns, effectiveSortField, effectiveSortOrder, calculatedWidths, effectivePage, effectivePageSize, serverFilterOptions, useServerMode]);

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

    const previewBody = (
        <>
            <div className="flex justify-between items-center px-4 py-2 border-b bg-white relative">
                <div className="flex items-center gap-3">
                    {asPage && onBack && (
                        <Button
                            icon={<ArrowLeftOutlined />}
                            onClick={onBack}
                        >
                            Back
                        </Button>
                    )}
                    <div className={`${iconBgColor} p-2 rounded-full`}>
                        <IconComponent className={`${iconColor} text-xl`} />
                    </div>
                    <h3 className="font-semibold text-lg m-0">
                        {title}
                    </h3>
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

                <div className="px-4 py-1.5 bg-gray-50 border-b flex items-center gap-3">
                    {!searchExpanded ? (
                        <Button
                            icon={<SearchOutlined />}
                            onClick={() => setSearchExpanded(true)}
                            size="middle"
                            title="Search"
                        />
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
                    <span className="text-sm text-gray-500">
                        {`${totalRowCount} row${totalRowCount === 1 ? "" : "s"}`}
                    </span>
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
                                            <FileExcelOutlined style={{ color: '#1d6f42' }} />
                                            <span className="font-medium">
                                                {`${investor.replace(/ /g, '_')}_${version.replace(/ /g, '_')}_${key.replace(/ /g, '')}`}
                                            </span>
                                            <span className="text-[10px] bg-gray-200 text-gray-600 px-1.5 rounded-full">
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
                    className="p-1 bg-gray-50 relative flex flex-col min-h-0"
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
                        <style>{`
                            /* Force scrollbars to be always visible and prominent */
                            .antd-excel-preview-table .ant-table-body,
                            .antd-excel-preview-table .ant-table-content {
                                scrollbar-width: thin !important;
                                scrollbar-color: #888 #f8f8f8 !important;
                                overflow: auto !important;
                            }

                            .antd-excel-preview-table .ant-table-body::-webkit-scrollbar,
                            .antd-excel-preview-table .ant-table-content::-webkit-scrollbar {
                                width: 10px !important;
                                height: 10px !important;
                                display: block !important;
                            }

                            .antd-excel-preview-table .ant-table-body::-webkit-scrollbar-track,
                            .antd-excel-preview-table .ant-table-content::-webkit-scrollbar-track {
                                background: #f1f1f1 !important;
                                border-radius: 10px !important;
                            }

                            .antd-excel-preview-table .ant-table-body::-webkit-scrollbar-thumb,
                            .antd-excel-preview-table .ant-table-content::-webkit-scrollbar-thumb {
                                background: #999 !important;
                                border-radius: 10px !important;
                                border: 2px solid #f1f1f1 !important;
                                min-height: 40px !important;
                            }

                            .antd-excel-preview-table .ant-table-body::-webkit-scrollbar-thumb:hover,
                            .antd-excel-preview-table .ant-table-content::-webkit-scrollbar-thumb:hover {
                                background: #666 !important;
                            }

                            .antd-excel-preview-table .ant-table-thead > tr > th {
                                background-color: #1F4E78 !important;
                                color: white !important;
                                font-weight: bold !important;
                                border-bottom: 1px solid #d9d9d9 !important;
                                border-right: 1px solid #d9d9d9 !important;
                                border-left: 1px solid #d9d9d9 !important;
                                text-align: center !important;
                                white-space: nowrap !important;
                            }
                            
                            .antd-excel-preview-table .ant-table-tbody > tr > td {
                                border-right: 1px solid #d9d9d9 !important;
                                border-left: 1px solid #d9d9d9 !important;
                                vertical-align: top !important;
                                padding: 6px 10px !important;
                            }

                            /* Ensure fixed columns stay on top and are styled correctly */
                            .ant-table-cell-fix-left,
                            .ant-table-cell-fix-right {
                                z-index: 2 !important;
                                background: #fff !important;
                            }

                            .antd-excel-preview-table .ant-table-thead > tr > th.ant-table-cell-fix-left {
                                background-color: #1a4369 !important;
                            }

                            .antd-excel-row:hover .ant-table-cell-fix-left,
                            .antd-excel-row:hover .ant-table-cell-fix-right {
                                background-color: #f5faff !important;
                            }

                            .antd-excel-preview-table .ant-table-tbody > tr:hover > td {
                                background-color: #f5faff !important;
                            }

                            .antd-excel-column {
                                min-width: 50px;
                            }

                            .antd-excel-preview-table {
                                border: 1px solid #d9d9d9 !important;
                            }
                        `}</style>
                        <OptimizedTable
                            columns={columnsMemo}
                            dataSource={paginatedData}
                            onChange={handleTableChange}
                            loading={useServerMode ? serverTable.loading : false}
                            externalFilters={effectiveFilters}
                            asPage={asPage}
                            isFullView={isFullView}
                        />
                    </div>

                    <div className="flex justify-end items-center mt-4 gap-4">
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
        </>
    );

    return (
        <>
            {asPage ? (
                <div
                    className={
                        isFullView
                            ? "fixed inset-0 z-50 flex flex-col bg-white overflow-hidden"
                            : "flex flex-col bg-white rounded-lg border border-[#e0e0e0] overflow-hidden shadow-sm"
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
            prefix={<SearchOutlined className="text-gray-400" />}
            value={innerValue}
            onChange={handleChange}
            className="bg-gray-50 border-none rounded-lg h-10 w-64"
            allowClear
        />
    );
});

// Memoized Table to prevent re-renders unless data or columns actually change
const OptimizedTable = memo(({ loading, dataSource, columns, onChange, externalFilters, asPage = false, isFullView = false }) => {
    const scrollY = isFullView
        ? "calc(100vh - 235px)"
        : asPage
        ? "calc(100vh - 345px)"
        : "calc(90vh - 220px)";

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
