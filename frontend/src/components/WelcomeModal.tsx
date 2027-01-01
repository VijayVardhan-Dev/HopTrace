import { useEffect, useRef } from "react";
import { ArrowRight, Link2, ShieldCheck, Sparkles, Upload } from "lucide-react";
import { ExpressiveShapeBadge } from "./ExpressiveShapes";

interface WelcomeModalProps {
  open: boolean;
  onClose: () => void;
  onTryRealWorld: () => void;
  onOpenAbout: () => void;
}

const FLOW_STEPS = ["Checkout", "Gateway", "Fraud", "Bank"] as const;

type MdDialogEl = HTMLElement & { open: boolean };

export function WelcomeModal({
  open,
  onClose,
  onTryRealWorld,
  onOpenAbout,
}: WelcomeModalProps) {
  const dialogRef = useRef<MdDialogEl>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.open = true;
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

  return (
    <md-dialog
      ref={dialogRef}
      className="ht-dialog ht-welcome-dialog"
      aria-label="Welcome to HopTrace"
    >
      <div slot="headline" className="ht-dialog-headline">
        <div className="ht-welcome-head">
          <ExpressiveShapeBadge
            shape="cookie-9"
            size={48}
            className="ht-brand-shape"
          >
            <Sparkles size={22} aria-hidden="true" />
          </ExpressiveShapeBadge>
          <div>
            <span className="m3e-headline-sm">Welcome to HopTrace</span>
            <p className="ht-dialog-subtitle m3e-body-sm">
              Find which payment step actually broke — in plain English
            </p>
          </div>
        </div>
        <md-gb-icon-button
          color="tonal"
          size="sm"
          aria-label="Close welcome guide"
          onClick={closeDialog}
        >
          <md-gb-icon>close</md-gb-icon>
        </md-gb-icon-button>
      </div>

      <div slot="content" className="ht-dialog-content">
        <md-gb-card color="filled" className="ht-welcome-hero">
          <div className="ht-welcome-hero-inner">
            <p className="m3e-body-md" style={{ margin: 0 }}>
              When an online payment fails, it travels through{" "}
              <strong>4 separate systems</strong>. One crash creates noisy
              errors everywhere, and logs often miss IDs — so teams blame the
              wrong service. <strong>HopTrace</strong> stitches the clues back
              together and points to the real culprit automatically.
            </p>

            <div className="ht-welcome-flow" aria-label="4 payment steps">
              {FLOW_STEPS.map((step, idx) => (
                <div key={step} className="ht-welcome-step">
                  <span className="ht-pill ht-pill--surface m3e-label-md">
                    {idx + 1}. {step}
                  </span>
                  {idx < FLOW_STEPS.length - 1 && (
                    <ArrowRight size={14} aria-hidden="true" />
                  )}
                </div>
              ))}
            </div>
          </div>
        </md-gb-card>

        <div className="ht-welcome-features">
          <div className="ht-welcome-feature">
            <span className="ht-welcome-icon" aria-hidden="true">
              <Link2 size={18} />
            </span>
            <div>
              <strong className="m3e-title-sm">Connects broken logs</strong>
              <p className="m3e-body-sm ht-cell-muted" style={{ margin: 0 }}>
                Links steps using shared IDs, or auto-matches by amount,
                merchant, and time when an ID is missing.
              </p>
            </div>
          </div>

          <div className="ht-welcome-feature">
            <span className="ht-welcome-icon" aria-hidden="true">
              <ShieldCheck size={18} />
            </span>
            <div>
              <strong className="m3e-title-sm">Honest &amp; privacy-safe</strong>
              <p className="m3e-body-sm ht-cell-muted" style={{ margin: 0 }}>
                Marks payments <strong>Unsure</strong> instead of guessing when
                logs are missing, and masks emails, cards &amp; phones.
              </p>
            </div>
          </div>

          <div className="ht-welcome-feature">
            <span className="ht-welcome-icon" aria-hidden="true">
              <Upload size={18} />
            </span>
            <div>
              <strong className="m3e-title-sm">Try real or custom logs</strong>
              <p className="m3e-body-sm ht-cell-muted" style={{ margin: 0 }}>
                Pick a preset above, click any payment to compare Auto vs.
                Manual raw logs, or upload Razorpay, Stripe, JSON, or CSV.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div slot="actions" className="ht-welcome-actions">
        <md-gb-button
          color="text"
          size="sm"
          onClick={() => {
            closeDialog();
            onOpenAbout();
          }}
        >
          <span>Meet the team</span>
        </md-gb-button>
        <div className="ht-upload-actions">
          <md-gb-button color="tonal" size="sm" onClick={closeDialog}>
            <span>Got it</span>
          </md-gb-button>
          <md-gb-button
            color="filled"
            size="sm"
            onClick={() => {
              closeDialog();
              onTryRealWorld();
            }}
          >
            <span>Try Real World</span>
          </md-gb-button>
        </div>
      </div>
    </md-dialog>
  );
}
