import { useEffect, useRef, useState, type DragEvent } from "react";
import { ShieldCheck, Upload, FileJson, X } from "lucide-react";
import { ingestLogs } from "../lib/api";
import type { IngestResponse } from "../types/hoptrace";

interface UploadLogsModalProps {
  open: boolean;
  onClose: () => void;
  onIngested: (result: IngestResponse, sourceLabel: string) => void;
}

type MdDialogEl = HTMLElement & { open: boolean };
type UploadTab = "upload" | "paste";

const SAMPLE_RAZORPAY_BANK_LOGS = JSON.stringify(
  [
    {
      event_id: "evt-judge-checkout",
      hop: "checkout",
      timestamp_utc: "2026-12-30T10:15:00Z",
      amount: 2499.0,
      currency: "INR",
      merchant_id: "MCH-RAZOR-01",
      customer_email: "priya.nair@shopdemo.in",
      card_number: "4532-8891-4420-9012",
      phone: "+91-98201-55432",
      order_id: "ORD-90421",
      status: "timeout",
      error_code: "CHK_DOWNSTREAM_TIMEOUT",
      error_message: "Checkout timed out waiting for gateway response",
      latency_ms: 2380,
    },
    {
      event: "payment.failed",
      created_at: 1798625701,
      payload: {
        payment: {
          entity: {
            id: "pay_Rzp90421",
            amount: 249900,
            currency: "INR",
            status: "failed",
            order_id: "ORD-90421",
            email: "priya.nair@shopdemo.in",
            contact: "+91-98201-55432",
            error_code: "GW_DOWNSTREAM_TIMEOUT",
            error_description: "Bank issuer did not respond in time",
            error_reason: "issuer_timeout",
            notes: {
              merchant_id: "MCH-RAZOR-01",
              latency_ms: 2120,
            },
            created_at: 1798625701,
          },
        },
      },
    },
    {
      event_id: "evt-judge-fraud",
      hop: "fraud_engine",
      timestamp_utc: "2026-12-30T10:14:59Z",
      amount: 2499.0,
      currency: "INR",
      merchant_id: "MCH-RAZOR-01",
      customer_email: "priya.nair@shopdemo.in",
      card_number: "4532-8891-4420-9012",
      phone: "+91-98201-55432",
      gateway_txn_id: "pay_Rzp90421",
      fraud_ref_id: "FRD-90421",
      status: "success",
      error_code: null,
      error_message: null,
      latency_ms: 145,
    },
    {
      event_id: "evt-judge-bank",
      hop: "bank_api",
      timestamp_utc: "2026-12-30T10:15:03Z",
      amount: 2499.0,
      currency: "INR",
      merchant_id: "MCH-RAZOR-01",
      customer_email: "priya.nair@shopdemo.in",
      card_number: "4532-8891-4420-9012",
      phone: "+91-98201-55432",
      gateway_txn_id: null,
      bank_rrn: "436612904210",
      status: "timeout",
      error_code: "BANK_ISSUER_TIMEOUT",
      error_message: "Issuer switch timed out for card 4532-8891-4420-9012",
      latency_ms: 2050,
    },
  ],
  null,
  2
);

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadLogsModal({
  open,
  onClose,
  onIngested,
}: UploadLogsModalProps) {
  const dialogRef = useRef<MdDialogEl>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<UploadTab>("upload");
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    size: number;
    content: string;
  } | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.open = true;
      setError(null);
    } else if (!open && el.open) {
      el.open = false;
    }
  }, [open]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleClosed = () => onClose();
    el.addEventListener("closed", handleClosed);
    return () => el.removeEventListener("closed", handleClosed);
  }, [onClose]);

  const closeDialog = () => {
    if (dialogRef.current) dialogRef.current.open = false;
    else onClose();
  };

  const readFile = (file: File) => {
    setError(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".json") && !lower.endsWith(".csv")) {
      setError("Please choose a .json or .csv file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      if (!text.trim()) {
        setError("That file appears to be empty.");
        return;
      }
      setSelectedFile({ name: file.name, size: file.size, content: text });
    };
    reader.onerror = () => {
      setError("Could not read that file. Please try again.");
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readFile(file);
  };

  const handleAnalyze = async () => {
    const content = tab === "upload" ? (selectedFile?.content ?? "") : pastedText;
    const filename = tab === "upload" ? selectedFile?.name ?? null : "pasted logs";
    if (!content.trim()) {
      setError(
        tab === "upload"
          ? "Drop or choose a .json or .csv file first."
          : "Paste JSON or CSV logs first, or load the sample."
      );
      return;
    }

    const fmt =
      tab === "upload" && selectedFile?.name.toLowerCase().endsWith(".csv")
        ? "csv"
        : "auto";

    setSubmitting(true);
    setError(null);
    try {
      const result = await ingestLogs({
        content,
        format: fmt,
        filename,
        reset: true,
      });
      onIngested(result, filename ?? "uploaded logs");
      closeDialog();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not parse those logs. Check the format and try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const hasContent =
    tab === "upload" ? Boolean(selectedFile?.content) : Boolean(pastedText.trim());

  return (
    <md-dialog
      ref={dialogRef}
      className="ht-dialog ht-upload-dialog"
      aria-label="Upload logs"
    >
      <div slot="headline" className="ht-dialog-headline">
        <div>
          <span className="m3e-headline-sm">Upload logs</span>
          <p className="ht-dialog-subtitle m3e-body-sm">
            Native JSON, Razorpay webhooks, Stripe webhooks, or CSV
          </p>
        </div>
        <md-gb-icon-button
          color="tonal"
          size="sm"
          aria-label="Close upload logs dialog"
          onClick={closeDialog}
        >
          <md-gb-icon>close</md-gb-icon>
        </md-gb-icon-button>
      </div>

      <div slot="content" className="ht-dialog-content">
        <div
          className="m3e-connected-group ht-upload-tabs"
          role="tablist"
          aria-label="Log input method"
        >
          <md-gb-button
            color={tab === "upload" ? "filled" : "tonal"}
            size="sm"
            type="toggle"
            selected={tab === "upload"}
            data-active={tab === "upload" ? "true" : "false"}
            role="tab"
            aria-selected={tab === "upload"}
            onClick={() => {
              setTab("upload");
              setError(null);
            }}
          >
            <span>Upload file</span>
          </md-gb-button>
          <md-gb-button
            color={tab === "paste" ? "filled" : "tonal"}
            size="sm"
            type="toggle"
            selected={tab === "paste"}
            data-active={tab === "paste" ? "true" : "false"}
            role="tab"
            aria-selected={tab === "paste"}
            onClick={() => {
              setTab("paste");
              setError(null);
            }}
          >
            <span>Paste logs</span>
          </md-gb-button>
        </div>

        {tab === "upload" ? (
          <div
            className="ht-dropzone"
            data-dragging={dragging}
            data-has-file={Boolean(selectedFile)}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Choose a JSON or CSV log file"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              className="ht-sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) readFile(file);
                e.target.value = "";
              }}
            />

            {selectedFile ? (
              <div
                className="ht-selected-file"
                onClick={(e) => e.stopPropagation()}
              >
                <span className="ht-selected-file-icon" aria-hidden="true">
                  <FileJson size={22} />
                </span>
                <div className="ht-selected-file-meta">
                  <strong className="m3e-title-sm">{selectedFile.name}</strong>
                  <span className="m3e-body-sm ht-tabular ht-cell-muted">
                    {formatFileSize(selectedFile.size)}
                  </span>
                </div>
                <button
                  type="button"
                  className="ht-icon-clear"
                  aria-label="Remove selected file"
                  onClick={() => setSelectedFile(null)}
                >
                  <X size={18} />
                </button>
              </div>
            ) : (
              <>
                <span className="ht-dropzone-icon" aria-hidden="true">
                  <Upload size={26} />
                </span>
                <p className="m3e-title-sm" style={{ margin: 0 }}>
                  Drop a .json or .csv file here
                </p>
                <p className="m3e-body-sm ht-cell-muted" style={{ margin: 0 }}>
                  or click to browse from your computer
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="ht-paste-area">
            <div className="ht-paste-head">
              <span className="m3e-label-md ht-cell-muted">
                JSON array, webhook object, or CSV rows
              </span>
              <md-gb-button
                color="tonal"
                size="xs"
                onClick={() => {
                  setPastedText(SAMPLE_RAZORPAY_BANK_LOGS);
                  setError(null);
                }}
              >
                <span>Load sample (Razorpay + Bank)</span>
              </md-gb-button>
            </div>
            <textarea
              className="ht-paste-textarea ht-mono"
              value={pastedText}
              onChange={(e) => {
                setPastedText(e.target.value);
                if (error) setError(null);
              }}
              placeholder='[{"hop": "checkout", "timestamp_utc": "2026-12-30T10:15:00Z", "amount": 499, "currency": "INR", ...}]'
              spellCheck={false}
              aria-label="Paste JSON or CSV payment logs"
            />
          </div>
        )}

        {error && (
          <div className="ht-inline-error m3e-body-sm" role="alert">
            <md-gb-icon className="m3e-icon-filled">error</md-gb-icon>
            <span>{error}</span>
          </div>
        )}

        <p className="ht-privacy-note m3e-body-sm">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>PII like emails, cards, and phones are masked before storage.</span>
        </p>
      </div>

      <div slot="actions" className="ht-upload-actions">
        <md-gb-button
          color="text"
          size="sm"
          disabled={submitting}
          onClick={closeDialog}
        >
          <span>Cancel</span>
        </md-gb-button>
        <md-gb-button
          color="filled"
          size="sm"
          disabled={submitting || !hasContent}
          onClick={() => void handleAnalyze()}
        >
          <span>{submitting ? "Analyzing…" : "Analyze logs"}</span>
        </md-gb-button>
      </div>
    </md-dialog>
  );
}
