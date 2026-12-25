// === ETAP 3: Budzet kontekstu 4096 (Jeden Mozg) ===
// 100% ES2019 safe (Chrome 79 / S9). Zero lookbehind, zero Unicode property escapes.

export interface KingMessage {
  role: string;
  content: unknown;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

export function estimateTokensConservative(text: unknown): number {
  const s = typeof text === "string" ? text : JSON.stringify(text || "");
  if (!s) return 0;
  // ~3.4 znaku na token dla jezyka polskiego z bezpiecznym marginesem
  return Math.ceil(s.length / 3.4) + 4;
}

export function estimateMessageTokens(msg: KingMessage): number {
  if (!msg) return 0;
  let total = estimateTokensConservative(msg.content) + 6;
  if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
    total += estimateTokensConservative(msg.tool_calls);
  }
  return total;
}

function groupAtomicTurns(messages: KingMessage[]): KingMessage[][] {
  const groups: KingMessage[][] = [];
  let i = 0;
  while (i < messages.length) {
    const m = messages[i];
    const hasToolCalls = Array.isArray(m?.tool_calls) && m.tool_calls.length > 0;
    if (hasToolCalls) {
      const grp: KingMessage[] = [m];
      let j = i + 1;
      while (j < messages.length && messages[j]?.role === "tool") {
        grp.push(messages[j]);
        j += 1;
      }
      groups.push(grp);
      i = j;
    } else {
      groups.push([m]);
      i += 1;
    }
  }
  return groups;
}

export function compactMessagesToContextWindow({
  system = "",
  messages = [],
  maxContextTokens = 4096,
  reserveOutputTokens = 768,
}: {
  system?: string;
  messages: KingMessage[];
  maxContextTokens?: number;
  reserveOutputTokens?: number;
}): {
  system: string;
  messages: KingMessage[];
  estimatedInputTokens: number;
  droppedTurnsCount: number;
  compacted: boolean;
} {
  const safeMax = Math.max(512, Number(maxContextTokens) || 4096);
  const safeReserve = Math.max(128, Math.min(Math.floor(safeMax * 0.4), Number(reserveOutputTokens) || 768));
  const budget = Math.max(256, safeMax - safeReserve);

  let sysText = String(system || "");
  let sysTokens = estimateTokensConservative(sysText);
  const maxSysBudget = Math.floor(budget * 0.45);
  let compacted = false;

  if (sysTokens > maxSysBudget) {
    const maxChars = Math.max(120, Math.floor((maxSysBudget - 8) * 3.4));
    sysText = `${sysText.slice(0, maxChars)}\n[...skrócono kontekst systemowy...]`;
    sysTokens = estimateTokensConservative(sysText);
    compacted = true;
  }

  const remainingForMsgs = Math.max(64, budget - sysTokens);
  const groups = groupAtomicTurns(Array.isArray(messages) ? messages : []);
  const keptGroups: KingMessage[][] = [];
  let used = 0;

  for (let i = groups.length - 1; i >= 0; i -= 1) {
    const grp = groups[i];
    let grpTokens = 0;
    for (let k = 0; k < grp.length; k += 1) {
      grpTokens += estimateMessageTokens(grp[k]);
    }
    if (keptGroups.length === 0 && grpTokens > remainingForMsgs) {
      // Zachowaj przynajmniej ostatnia ture ze skroconym tekstem, zeby nie wyslac pustej rozmowy
      const last = grp[grp.length - 1];
      const maxChars = Math.max(60, Math.floor((remainingForMsgs - 12) * 3.4));
      const trimmedContent = typeof last.content === "string"
        ? `${last.content.slice(0, maxChars)}…`
        : last.content;
      keptGroups.unshift([{ role: last.role, content: trimmedContent }]);
      used = Math.min(remainingForMsgs, estimateMessageTokens({ role: last.role, content: trimmedContent }));
      compacted = true;
      break;
    }
    if (used + grpTokens <= remainingForMsgs) {
      keptGroups.unshift(grp);
      used += grpTokens;
    } else {
      compacted = true;
      break;
    }
  }

  const flatKept: KingMessage[] = [];
  for (let i = 0; i < keptGroups.length; i += 1) {
    for (let j = 0; j < keptGroups[i].length; j += 1) {
      flatKept.push(keptGroups[i][j]);
    }
  }

  const droppedTurnsCount = Math.max(0, (Array.isArray(messages) ? messages.length : 0) - flatKept.length);
  if (droppedTurnsCount > 0) {
    const summaryMsg: KingMessage = {
      role: "system",
      content: `[Skrócono ${droppedTurnsCount} starszych wiadomości, aby zmieścić się w oknie modelu ${safeMax} tokenów.]`,
    };
    const sumTok = estimateMessageTokens(summaryMsg);
    if (sysTokens + used + sumTok <= budget) {
      flatKept.unshift(summaryMsg);
      used += sumTok;
    }
  }

  return {
    system: sysText,
    messages: flatKept,
    estimatedInputTokens: sysTokens + used,
    droppedTurnsCount,
    compacted,
  };
}
