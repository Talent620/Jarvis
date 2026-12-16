import { useEffect, useRef, useState } from "react";
import { resolvePromptDialog, subscribePromptDialog, type PromptDialogRequest } from "../lib/promptDialog";
import Modal from "./Modal";

function PromptModalInner({ req }: { req: PromptDialogRequest }) {
  const [val, setVal] = useState(req.defaultValue ?? "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setVal(req.defaultValue ?? "");
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 20);
    return () => window.clearTimeout(t);
  }, [req.id, req.defaultValue]);

  const submit = () => resolvePromptDialog(val);
  const cancel = () => resolvePromptDialog(null);
  const title = req.title || "Wprowadź wartość";

  return (
    <Modal
      title={title}
      onClose={cancel}
      variant="dialog"
      sheetStyle={{ zIndex: 90 }}
      panelStyle={{ maxWidth: 440 }}
      footStyle={{ display: "flex", gap: 8 }}
      foot={
        <>
          <button type="button" className="btn" style={{ marginTop: 0, flex: 1 }} onClick={cancel}>
            {req.cancelLabel || "Anuluj"}
          </button>
          <button type="button" className="btn primary" style={{ marginTop: 0, flex: 1 }} onClick={submit}>
            {req.confirmLabel || "OK"}
          </button>
        </>
      }
    >
      <p style={{ margin: "2px 0 12px", whiteSpace: "pre-line", lineHeight: 1.45 }}>{req.message}</p>
      <div className="field">
        <input
          ref={inputRef}
          type={req.inputType === "password" ? "password" : "text"}
          value={val}
          placeholder={req.placeholder || ""}
          aria-label={req.title || req.message}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
      </div>
    </Modal>
  );
}

export default function PromptModal() {
  const [req, setReq] = useState<PromptDialogRequest | null>(null);
  useEffect(() => subscribePromptDialog(setReq), []);
  if (!req) return null;
  return <PromptModalInner key={req.id} req={req} />;
}
