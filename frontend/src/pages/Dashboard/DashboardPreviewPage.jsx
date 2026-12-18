import React, { useMemo, useState, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Button, Result } from "antd";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { ExcelPreviewContent } from "../../components/ExcelPreviewModal";
import { ingestAPI, compareAPI } from "../../services/api";
import { decodeRecordId } from "../../utils/routeCipher";
import { showToast } from "../../utils/toast";

const INGEST_HIDDEN_COLUMNS = [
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

const DashboardPreviewPage = ({ mode = "ingest" }) => {
    const { encryptedId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const isComparisonMode = mode === "compare";

    const initialRecord = location.state?.record || null;

    const recordId = useMemo(() => {
        try {
            return decodeRecordId(encryptedId);
        } catch (err) {
            console.error("Failed to decode record ID:", err);
            return null;
        }
    }, [encryptedId]);

    const [metadata, setMetadata] = useState(() => ({
        investor: initialRecord?.investor || "",
        version: initialRecord?.version || "",
        file1_name: initialRecord?.uploadedFile1 || "",
        file2_name: initialRecord?.uploadedFile2 || "",
        sampleRow: null,
    }));

    const handleMetadataLoaded = useCallback((payload) => {
        if (!payload) return;
        setMetadata((prev) => ({
            investor: payload.investor || prev.investor,
            version: payload.version || prev.version,
            file1_name: payload.file1_name || prev.file1_name,
            file2_name: payload.file2_name || prev.file2_name,
            sampleRow:
                Array.isArray(payload.items) && payload.items.length > 0
                    ? payload.items[0]
                    : prev.sampleRow,
        }));
    }, []);

    const previewTitle = useMemo(() => {
        if (!isComparisonMode) {
            const investor = metadata.investor || " - ";
            const version = metadata.version || " - ";
            return `Preview: ${investor} - ${version}`;
        }
        const file1 = metadata.file1_name || " - ";
        const file2 = metadata.file2_name || " - ";
        return `Preview: ${file1} vs ${file2}`;
    }, [isComparisonMode, metadata]);

    const previewColumns = useMemo(() => {
        if (!isComparisonMode) {
            const previewData = initialRecord?.preview_data;
            let sample = metadata.sampleRow;

            if (!sample && previewData) {
                const isArray = Array.isArray(previewData);
                const firstTabKey = !isArray ? Object.keys(previewData)[0] : null;
                sample = isArray
                    ? previewData[0]
                    : firstTabKey
                    ? previewData[firstTabKey]?.[0]
                    : null;
            }

            if (!sample) return null;

            const visibleKeys = Object.keys(sample).filter(
                (key) => !INGEST_HIDDEN_COLUMNS.includes(key)
            );

            return visibleKeys.map((key) => {
                if (key.toLowerCase() === "hard_soft_classification") {
                    return {
                        title: "PPE FIELD TYPE",
                        dataIndex: key,
                        key,
                    };
                }
                return {
                    dataIndex: key,
                    key,
                };
            });
        }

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
                title: metadata.file1_name
                    ? metadata.file1_name.replace(/\.xlsx?$/, "")
                    : "Guideline 1",
                dataIndex: "guideline_1",
                key: "guideline_1",
                width: 400,
            },
            {
                title: metadata.file2_name
                    ? metadata.file2_name.replace(/\.xlsx?$/, "")
                    : "Guideline 2",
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
    }, [isComparisonMode, initialRecord, metadata]);

    const handleBack = useCallback(() => {
        navigate("/dashboard", { state: { activeTab: mode } });
    }, [navigate, mode]);

    const handleDownload = useCallback(
        (guidelineType = null) => {
            if (!recordId) return;
            try {
                if (!isComparisonMode) {
                    ingestAPI.downloadExcel(recordId, guidelineType);
                } else {
                    compareAPI.downloadExcel(recordId);
                }
                showToast.success("Download started");
            } catch (error) {
                console.error("Download failed:", error);
            }
        },
        [isComparisonMode, recordId]
    );

    if (!recordId) {
        return (
            <div className="p-6 bg-[var(--ld-surface)] rounded-lg border border-[var(--ld-gray-border)] shadow-sm">
                <Result
                    status="error"
                    title="Invalid Preview URL"
                    subTitle="The requested preview link is invalid or malformed."
                    extra={
                        <Button
                            type="primary"
                            icon={<ArrowLeftOutlined />}
                            onClick={handleBack}
                        >
                            Back to Dashboard
                        </Button>
                    }
                />
            </div>
        );
    }

    return (
        <div className="p-3">
            <ExcelPreviewContent
                asPage={true}
                visible={true}
                onBack={handleBack}
                onMetadataLoaded={handleMetadataLoaded}
                title={previewTitle}
                data={initialRecord?.preview_data || []}
                columns={previewColumns}
                showRowCount={false}
                pageSize={20}
                onDownload={handleDownload}
                sessionId={recordId}
                isComparisonMode={isComparisonMode}
                investor={metadata.investor}
                version={metadata.version}
            />
        </div>
    );
};

export default DashboardPreviewPage;

