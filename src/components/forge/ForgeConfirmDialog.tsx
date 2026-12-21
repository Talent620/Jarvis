/**
 * ForgeConfirmDialog — natywny <dialog> potwierdzania ryzykownych operacji (apply worktree, hot-swap, rollback).
 * Bezpieczny autofocus na przycisku „Anuluj”. 100% ES2019 safe.
 */
import { useEffect, useRef } from "react";
import { AlertTriangle, X } from "lucide-react";
import type { ForgeConfirmRequest } from "./forgeTypes";

export interface ForgeConfirmDialogProps {
  request: ForgeConfirmRequest | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function ForgeConfirmDialog({
  request,
  busy = false,
  onCancel,
  onConfirm,
}: ForgeConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (request) {
      try {
        if (typeof dlg.showModal === "function") {
          if (!dlg.open) dlg.showModal();
        } else {
          dlg.setAttribute("open", "true");
        }
      } catch {
        dlg.setAttribute("open", "true");
      }
      setTimeout(() => {
        try { cancelBtnRef.current?.focus(); } catch { /* ignore */ }
      }, 0);
    } else {
      try {
        if (typeof dlg.close === "function" && dlg.open) dlg.close();
        else dlg.removeAttribute("open");
      } catch {
        dlg.removeAttribute("open");
      }
    }
  }, [request]);

  if (!request) return null;

  return (
    <dialog
      ref={dialogRef}
      className="smw-dialog smw-confirm-dialog"
      aria-labelledby="forge-confirm-title"
      data-testid="forge-confirm-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <div className="smw-dialog-head">
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <AlertTriangle size={17} style={{ color: request.danger ? "#e06b6b" : "#e0a64b" }} aria-hidden="true" />
          <h1 id="forge-confirm-title" className="smw-dialog-title">{request.title}</h1>
        </div>
        <button type="button" className="fmf-btn" onClick={onCancel} disabled={busy} aria-label="Zamknij potwierdzenie">
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="smw-dialog-body">
        <p style={{ margin: 0, lineHeight: 1.55 }}>{request.message}</p>
      </div>
      <div className="smw-dialog-foot">
        <button
          ref={cancelBtnRef}
          type="button"
          className="fmf-btn"
          onClick={onCancel}
          disabled={busy}
          autoFocus
        >
          Anuluj
        </button>
        <button
          type="button"
          className={`fmf-btn${request.danger ? "" : " fmf-btn-primary"}`}
          style={request.danger ? { borderColor: "rgba(224,107,107,0.65)", background: "rgba(224,107,107,0.18)", color: "#ffd2d2" } : undefined}
          onClick={onConfirm}
          disabled={busy}
          data-testid="forge-confirm-accept-btn"
        >
          {busy ? "Wykonuję…" : request.confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
