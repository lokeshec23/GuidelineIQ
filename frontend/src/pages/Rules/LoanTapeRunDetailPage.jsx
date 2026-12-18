import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Result, Skeleton } from "antd";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ChevronLeft, Download, Trash2 } from "../../components/common/LucideIcons";
import ConfirmModal from "../../components/ConfirmModal";
import LoanList from "../../components/Rules/LoanList";
import { rulesAPI } from "../../services/api";
import { decodeRecordId } from "../../utils/routeCipher";
import { showToast, getErrorMessage } from "../../utils/toast";
import { triggerBlobDownload } from "./rulesUtils";
import "./GuidelineRulesPage.css";

export default function LoanTapeRunDetailPage() {
  const { encryptedId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const runId = useMemo(() => {
    try {
      return decodeRecordId(encryptedId);
    } catch {
      return null;
    }
  }, [encryptedId]);

  const [runData, setRunData] = useState(location.state?.run || null);
  const [loading, setLoading] = useState(!location.state?.run);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [downloadingXlsx, setDownloadingXlsx] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingRun, setDeletingRun] = useState(false);

  const loadRunDetail = useCallback(async () => {
    if (!runId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await rulesAPI.getRunLoanList(runId);
      setRunData(res.data);
    } catch (err) {
      const msg = getErrorMessage(err);
      setLoadError(msg);
      showToast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [runId]);

  useEffect(() => {
    loadRunDetail();
  }, [loadRunDetail]);

  const handleBack = useCallback(() => {
    navigate("/rules", { state: { activeTab: "tape" } });
  }, [navigate]);

  const handleDownloadLoanListXlsx = async () => {
    if (!runId) return;
    setDownloadingXlsx(true);
    setActionError(null);
    try {
      const res = await rulesAPI.downloadLoanListXlsx(runId);
      triggerBlobDownload(res.data, `Loan_List_${runId}.xlsx`);
    } catch (err) {
      const msg = getErrorMessage(err);
      setActionError(msg);
      showToast.error(msg);
    } finally {
      setDownloadingXlsx(false);
    }
  };

  const handleDownloadLoanPdf = async (loanRef) => {
    if (!runId) return;
    setActionError(null);
    try {
      const res = await rulesAPI.downloadLoanPdf(runId, loanRef);
      triggerBlobDownload(res.data, `${loanRef}_rule_trace.pdf`);
    } catch (err) {
      const msg = getErrorMessage(err);
      setActionError(msg);
      showToast.error(msg);
    }
  };

  const handleDeleteRun = async () => {
    if (!runId) return;
    setDeletingRun(true);
    setActionError(null);
    try {
      await rulesAPI.deleteRun(runId);
      showToast.success("Loan tape evaluation run deleted.");
      navigate("/rules", { state: { activeTab: "tape" } });
    } catch (err) {
      const msg = getErrorMessage(err);
      setActionError(msg);
      showToast.error(msg);
      setDeletingRun(false);
    }
  };

  if (!runId) {
    return (
      <div className="glr-page">
        <Result
          status="404"
          title="Evaluation Run Not Found"
          subTitle="The requested loan tape evaluation link is invalid."
          extra={
            <Button type="primary" onClick={handleBack}>
              Back to Loan Tape Evaluation
            </Button>
          }
        />
      </div>
    );
  }

  const summary = runData?.summary || location.state?.runSummary?.summary || {};
  const runOutcomes = summary.outcomes || {};
  const tapeFilename =
    runData?.tape_filename || location.state?.runSummary?.tape_filename || "Loan Tape Run";
  const loans = runData?.loans || [];

  return (
    <div className="glr-page">
      <header className="glr-detail-header">
        <div className="glr-detail-header-left">
          <Button icon={<ChevronLeft size={15} />} onClick={handleBack}>
            Back
          </Button>
          <div>
            <h1 className="glr-title">{tapeFilename}</h1>
            <p className="glr-subtitle">
              {runData?.registry_id ? `Registry: ${runData.registry_id} · ` : ""}
              {loans.length} evaluated {loans.length === 1 ? "loan" : "loans"}
            </p>
          </div>
        </div>

        <div className="glr-header-actions">
          <Button
            type="primary"
            icon={<Download size={14} />}
            onClick={handleDownloadLoanListXlsx}
            loading={downloadingXlsx}
            disabled={!runData}
          >
            Download Loan_List.xlsx
          </Button>
          <Button
            danger
            icon={<Trash2 size={14} />}
            onClick={() => setDeleteModalOpen(true)}
          >
            Delete Run
          </Button>
        </div>
      </header>

      {loading && !runData ? (
        <div className="glr-card">
          <Skeleton active paragraph={{ rows: 8 }} />
        </div>
      ) : loadError && !runData ? (
        <Result
          status="error"
          title="Unable to Load Evaluation Run"
          subTitle={loadError}
          extra={[
            <Button key="retry" onClick={loadRunDetail}>
              Retry
            </Button>,
            <Button key="back" type="primary" onClick={handleBack}>
              Back to Loan Tape Evaluation
            </Button>,
          ]}
        />
      ) : (
        <>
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
          {summary.review_gate && !summary.review_gate.all_signed_off && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 14 }}
              message="Run Executed With Non-Signed-Off Rules"
              description={`${summary.review_gate.non_signed_off_count} of ${summary.review_gate.total_rules} rules in this run were not signed off.`}
            />
          )}

          <div className="glr-stats-grid">
            <div className="glr-stat-card">
              <div className="glr-stat-label">Total Loans</div>
              <div className="glr-stat-value">{loans.length}</div>
            </div>
            <div className="glr-stat-card">
              <div className="glr-stat-label">Fail</div>
              <div className="glr-stat-value fail">{runOutcomes.FAIL ?? 0}</div>
            </div>
            <div className="glr-stat-card">
              <div className="glr-stat-label">Review</div>
              <div className="glr-stat-value review">{runOutcomes.REVIEW ?? 0}</div>
            </div>
            <div className="glr-stat-card">
              <div className="glr-stat-label">Clean</div>
              <div className="glr-stat-value clean">{runOutcomes.CLEAN ?? 0}</div>
            </div>
          </div>

          <div className="glr-card">
            <LoanList loans={loans} onDownloadPdf={handleDownloadLoanPdf} />
          </div>
        </>
      )}

      <ConfirmModal
        visible={deleteModalOpen}
        onConfirm={handleDeleteRun}
        onCancel={() => !deletingRun && setDeleteModalOpen(false)}
        title="Delete Evaluation Run"
        message={`Are you sure you want to permanently delete the evaluation run for "${tapeFilename}"?`}
        confirmText="Yes, Delete"
        cancelText="Cancel"
        danger={true}
        loading={deletingRun}
      />
    </div>
  );
}
