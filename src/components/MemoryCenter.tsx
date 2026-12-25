import { useState } from "react";
import { store } from "../lib/store";
import { useStore } from "../hooks/useStore";
import { rememberFact, rememberForever, forgetMemoryByQuery, deleteFact, setFactPinned, setFactForever, editFact } from "../lib/memory";
import Modal from "./Modal";
import { toast } from "../lib/toast";

// Centrum Pamięci — „co JARVIS o mnie wie", z pełną kontrolą: przeglądaj, edytuj,
// przypinaj, oznaczaj „NA ZAWSZE" i usuwaj fakty (także po temacie).
export default function MemoryCenter({ onClose }: { onClose: () => void }) {
  useStore(); // odśwież po zmianach w store
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newKey, setNewKey] = useState("");
  const [newVal, setNewVal] = useState("");
  const [newForever, setNewForever] = useState(false);
  const [forgetQ, setForgetQ] = useState("");

  const facts = [...(store.data.memory || [])].sort(
    (a, b) =>
      Number(Boolean(b.forever)) - Number(Boolean(a.forever)) ||
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      b.createdAt - a.createdAt,
  );
  const foreverCount = facts.filter((f) => Boolean(f.forever)).length;
  const ql = q.trim().toLowerCase();
  const shown = ql ? facts.filter((f) => `${f.key} ${f.value}`.toLowerCase().includes(ql)) : facts;

  const saveEdit = (id: string) => { editFact(id, draft.trim()); setEditing(null); };
  const add = () => {
    if (!newVal.trim()) return;
    if (newForever) {
      rememberForever(newKey.trim(), newVal.trim());
      toast("🔒 Zapamiętane na zawsze");
    } else if (newKey.trim()) {
      rememberFact(newKey.trim(), newVal.trim());
      toast("✅ Zapamiętane");
    } else {
      rememberForever("", newVal.trim());
      toast("🔒 Zapamiętane na zawsze");
    }
    setNewKey(""); setNewVal("");
  };
  const forgetTopic = () => {
    const clean = forgetQ.trim();
    if (!clean) return;
    const res = forgetMemoryByQuery(clean);
    setForgetQ("");
    if (res.totalRemoved > 0) {
      toast(`🧹 Usunięto z pamięci: ${res.totalRemoved}`);
    } else {
      toast(`Nie znaleziono wpisów dla „${clean}”`);
    }
  };

  return (
    <Modal
      title="🧠 Co JARVIS o mnie wie"
      onClose={onClose}
      foot={<button className="btn primary" onClick={onClose}>Zamknij</button>}
    >
          <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
            Pełna kontrola nad pamięcią. {facts.length} {facts.length === 1 ? "fakt" : "faktów"} · na zawsze: {foreverCount}. Wpisy 🔒 NA ZAWSZE nigdy nie wygasają i nie są nadpisywane.
          </p>

          {/* Dodaj fakt ręcznie */}
          <div style={{ display: "flex", gap: 8, marginBottom: 6 }}>
            <input className="ta" style={{ flex: "0 0 34%", minHeight: 0, padding: "8px 10px" }} placeholder="klucz (opcjonalny)" value={newKey} onChange={(e) => setNewKey(e.target.value)} />
            <input className="ta" style={{ flex: 1, minHeight: 0, padding: "8px 10px" }} placeholder="wartość / treść" value={newVal} onChange={(e) => setNewVal(e.target.value)} />
            <button className="btn primary" style={{ width: "auto" }} onClick={add}>＋</button>
          </div>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, marginBottom: 10, cursor: "pointer" }}>
            <input type="checkbox" checked={newForever} onChange={(e) => setNewForever(e.target.checked)} />
            <span>🔒 Zapamiętaj na zawsze</span>
          </label>

          {/* Szybkie zapominanie po temacie */}
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <input className="ta" style={{ flex: 1, minHeight: 0, padding: "8px 10px" }} placeholder="🧹 Zapomnij po temacie (np. stary adres, pies Burek)…" value={forgetQ} onChange={(e) => setForgetQ(e.target.value)} />
            <button className="btn" style={{ width: "auto" }} onClick={forgetTopic}>Zapomnij</button>
          </div>

          {facts.length > 6 && (
            <input className="ta" style={{ minHeight: 0, padding: "8px 10px", marginBottom: 8 }} placeholder="🔎 szukaj w pamięci…" value={q} onChange={(e) => setQ(e.target.value)} />
          )}

          {shown.length === 0 && <p className="muted">{facts.length ? "Brak wyników." : "JARVIS jeszcze nic o Tobie nie zapamiętał. Powiedz „zapamiętaj na zawsze, że…” albo dodaj fakt powyżej."}</p>}

          {shown.map((f) => (
            <div className="status-row" key={f.id}>
              <div className="status-main">
                <div className="status-title">
                  {f.forever ? "🔒 " : f.pinned ? "📌 " : ""}{f.key}
                  {f.forever && (
                    <span style={{ marginLeft: 8, fontSize: 10, padding: "2px 6px", borderRadius: 6, background: "rgba(45,212,191,0.16)", color: "#5eead4", border: "1px solid rgba(45,212,191,0.45)", fontWeight: 700 }}>
                      NA ZAWSZE
                    </span>
                  )}
                </div>
                {editing === f.id ? (
                  <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                    <input className="ta" style={{ flex: 1, minHeight: 0, padding: "8px 10px" }} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
                    <button className="btn primary" style={{ width: "auto" }} onClick={() => saveEdit(f.id)}>Zapisz</button>
                  </div>
                ) : (
                  <div className="status-detail">{f.value}</div>
                )}
              </div>
              {editing !== f.id && (
                <div style={{ display: "flex", gap: 6, flex: "0 0 auto" }}>
                  <button className="icon-btn" title={f.forever ? "Zdejmij NA ZAWSZE" : "Zapamiętaj NA ZAWSZE"} onClick={() => { setFactForever(f.id, !f.forever); toast(f.forever ? "🔓 Zdjęto flagę NA ZAWSZE" : "🔒 Zapisano NA ZAWSZE"); }}>{f.forever ? "🔒" : "🔓"}</button>
                  <button className="icon-btn" title={f.pinned ? "Odepnij" : "Przypnij"} onClick={() => setFactPinned(f.id, !f.pinned)}>{f.pinned ? "📌" : "📍"}</button>
                  <button className="icon-btn" title="Edytuj" onClick={() => { setEditing(f.id); setDraft(f.value); }}>✏</button>
                  <button className="icon-btn" title="Usuń" onClick={() => { deleteFact(f.id); toast("🗑 Usunięto z pamięci"); }}>🗑</button>
                </div>
              )}
            </div>
          ))}
    </Modal>
  );
}
