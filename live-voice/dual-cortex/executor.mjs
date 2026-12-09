/**
 * JARVIS DUAL-CORTEX — Samoweryfikująca Pętla Egzekucji (Observe → Plan → RiskGuard → Act → Verify → SelfHeal)
 * z korektą kursu Barge-In w locie oraz bramką potwierdzenia akcji wysokiego ryzyka.
 */
import { extractContextUrlOrTarget, resolveDeicticIntent } from "./world-state.mjs";
import { redactSecrets } from "../config.mjs";

export function createDualCortexExecutor({ ubuntuDriver, androidBridge, worldState, toolBridge, basePort = 3230 } = {}) {
  const sessionControllers = new Map(); // sessionId -> AbortController

  function registerConfirmedActionHandlers() {
    if (!toolBridge || typeof toolBridge.setCustomConfirmHandler !== "function") return;
    toolBridge.setCustomConfirmHandler(async (ticket) => {
      if (!ticket?.tool?.startsWith("cortex_")) return null;

      if (ticket.tool === "cortex_whatsapp_reply") {
        const res = await androidBridge.executeConfirmedMessaging(ticket.args, { sessionId: ticket.sessionId });
        worldState.recordAction({
          kind: "android_messaging_reply",
          target: ticket.args?.recipient || ticket.args?.platform,
          ok: res.ok,
          verified: res.ok,
          summary: res.ok ? `Otwarto gotową odpowiedź w ${ticket.args.platform} na telefonie.` : res.error,
        });
        return {
          ok: res.ok,
          approved: true,
          tool: ticket.tool,
          summary: res.ok
            ? `Wykonano: ${ticket.summary} (przekazano bezpiecznie na telefon przez ${res.backend}).`
            : `Nie udało się wysłać na telefon: ${res.error}`,
        };
      }

      if (ticket.tool === "cortex_install_and_restart") {
        const pkg = String(ticket.args?.packageName || "").trim();
        const svc = String(ticket.args?.serviceName || "jarvis-live").trim();
        const steps = [];
        if (pkg) {
          if (!/^[a-z0-9._+-]{2,48}$/i.test(pkg)) {
            return { ok: false, approved: true, tool: ticket.tool, summary: `Odrzucono nieprawidłową nazwę pakietu: ${pkg}` };
          }
          steps.push(`Pakiet ${pkg}: zatwierdzono (komenda: sudo apt-get install -y ${pkg}).`);
        }
        const svcRes = await ubuntuDriver.manageUbuntuService(svc, "restart");
        steps.push(svcRes.ok ? `Usługa ${svcRes.unit} zrestartowana (${svcRes.state}).` : `Usługa ${svcRes.unit}: ${svcRes.output || svcRes.error}`);
        worldState.recordAction({
          kind: "ubuntu_service_control",
          target: svc,
          ok: svcRes.ok,
          verified: svcRes.ok,
          summary: steps.join(" "),
        });
        return {
          ok: svcRes.ok,
          approved: true,
          tool: ticket.tool,
          summary: steps.join(" "),
        };
      }

      return null;
    });
  }

  registerConfirmedActionHandlers();

  function onBargeIn(sessionId, source = "vad") {
    const ctrl = sessionControllers.get(sessionId);
    if (ctrl && !ctrl.signal.aborted) {
      ctrl.abort(`barge_in:${source}`);
    }
    const prev = worldState.getSessionExecution(sessionId);
    if (prev?.lastExecution) {
      worldState.setSessionExecution(sessionId, {
        interruptedStep: prev.lastExecution,
        interruptedAt: Date.now(),
      });
    }
  }

  function makeCombinedAbort(sessionId, externalSignal) {
    const prevCtrl = sessionControllers.get(sessionId);
    if (prevCtrl && !prevCtrl.signal.aborted) prevCtrl.abort("superseded");

    const ctrl = new AbortController();
    sessionControllers.set(sessionId, ctrl);
    const onExt = () => ctrl.abort(externalSignal?.reason || "external");
    if (externalSignal) {
      if (externalSignal.aborted) ctrl.abort(externalSignal.reason);
      else externalSignal.addEventListener("abort", onExt, { once: true });
    }
    return {
      signal: ctrl.signal,
      cleanup: () => {
        if (externalSignal) externalSignal.removeEventListener("abort", onExt);
        if (sessionControllers.get(sessionId) === ctrl) sessionControllers.delete(sessionId);
      },
    };
  }

  async function executeIntent(intent, { sessionId = "default", signal, emitStep = () => {}, unrestricted = false } = {}) {
    if (!intent) return null;
    const { signal: stepSignal, cleanup } = makeCombinedAbort(sessionId, signal);

    const step = (phase, detail, ok = true) => {
      emitStep({ phase, kind: intent.kind, detail: redactSecrets(String(detail || "")), ok, at: Date.now() });
    };

    try {
      if (intent.kind === "emergency_stop") {
        onBargeIn(sessionId, "emergency_stop");
        step("stop", "Zatrzymano natychmiast wszystkie aktywne akcje Ubuntu i Android.");
        worldState.recordAction({ kind: "emergency_stop", target: "all", ok: true, verified: true, summary: "Awaryjny STOP wykonany." });
        return {
          handled: true,
          directSpeak: true,
          ok: true,
          spokenSummary: "Zatrzymałem wszystkie działania na Ubuntu i telefonie. Słucham dalszych instrukcji.",
        };
      }

      if (stepSignal.aborted) {
        return { handled: true, aborted: true, ok: false, spokenSummary: "Przerwano bieżącą akcję." };
      }

      step("observe", "Skanuję aktualny stan Ubuntu oraz Androida…");
      const snap = await worldState.refreshSnapshot({
        includeHeavy: intent.kind === "ubuntu_error_triage" || intent.kind === "ubuntu_project_launch",
        signal: stepSignal,
      });

      if (stepSignal.aborted) {
        return { handled: true, aborted: true, ok: false, spokenSummary: "Przerwano przed wykonaniem akcji." };
      }

      // === Korekta kursu w locie („czekaj, nie to okno, to drugie”) ===
      if (intent.kind === "course_correction") {
        const lastExec = worldState.getSessionExecution(sessionId)?.lastExecution;
        const excludeIds = Array.from(new Set([...(intent.excludeIds || []), ...(lastExec?.targetWindowId ? [String(lastExec.targetWindowId)] : [])]));
        const target = intent.mode === "by_query" && intent.query ? intent.query : "__second_other__";
        step("self_heal", "Koryguję cel w locie — przełączam na drugie okno…");
        const focusRes = await ubuntuDriver.focusUbuntuWindow(target, { excludeIds, signal: stepSignal });
        worldState.setSessionExecution(sessionId, {
          lastExecution: { kind: "course_correction", targetWindowId: focusRes.window?.id || null, windowTitle: focusRes.window?.title || "" },
        });
        worldState.recordAction({
          kind: "course_correction",
          target: focusRes.window?.title || target,
          ok: focusRes.ok,
          verified: Boolean(focusRes.verified),
          summary: focusRes.ok ? `Skorygowano na okno: ${focusRes.window?.title}` : focusRes.error,
        });
        step("verify", focusRes.ok ? `Aktywne okno zweryfikowane: ${focusRes.window?.title}` : focusRes.error, focusRes.ok);
        return {
          handled: true,
          directSpeak: true,
          ok: focusRes.ok,
          data: focusRes,
          spokenSummary: focusRes.ok
            ? `Już poprawiam — przełączyłem na drugie okno: ${focusRes.window?.title}.`
            : `Nie mogłem przełączyć na drugie okno: ${focusRes.error}`,
        };
      }

      // === Okna Ubuntu (focus / list / dismiss popup) ===
      if (intent.kind === "ubuntu_window_control") {
        if (intent.action === "list") {
          const list = snap.ubuntu.openWindows || [];
          const summary = list.length
            ? `Otwarte okna na Ubuntu: ${list.slice(0, 6).map((w) => `${w.index}. ${w.title}`).join(", ")}.`
            : "Nie wykryłem otwartych okien w bieżącej sesji graficznej Ubuntu.";
          step("verify", summary, true);
          return { handled: true, directSpeak: true, ok: true, data: list, spokenSummary: summary };
        }
        if (intent.action === "accept_popup") {
          step("act", "Szukam przycisku Akceptuj / Zezwól / Potwierdź w aktywnym oknie…");
          const labels = ["akceptuj", "akceptuję", "zezwól", "potwierdź", "zatwierdź", "zgadzam", "kontynuuj", "tak", "ok", "accept", "allow", "confirm"];
          for (const lbl of labels) {
            const actRes = await ubuntuDriver.actUbuntuUiNode({ query: lbl, action: "click", signal: stepSignal });
            if (actRes.blocked) {
              return { handled: true, directSpeak: true, ok: false, data: actRes, spokenSummary: actRes.error || "RiskGuard zablokował okno uwierzytelniania." };
            }
            if (actRes.ok) {
              worldState.recordAction({ kind: "ubuntu_accept_popup", target: actRes.name || lbl, ok: true, verified: true, summary: `Kliknięto ${actRes.name || lbl}` });
              step("verify", `Kliknięto „${actRes.name || lbl}” przez AT-SPI2.`, true);
              return { handled: true, directSpeak: true, ok: true, data: actRes, spokenSummary: `Kliknąłem przycisk „${actRes.name || lbl}” w aktywnym oknie.` };
            }
            if (!actRes.ok && actRes.x != null && actRes.y != null) {
              const clk = await ubuntuDriver.sendUbuntuInput({ kind: "click", x: actRes.x, y: actRes.y, signal: stepSignal });
              if (clk.ok) {
                worldState.recordAction({ kind: "ubuntu_accept_popup", target: actRes.name || lbl, ok: true, verified: true, summary: `Kliknięto ${actRes.name || lbl}` });
                step("verify", `Kliknięto „${actRes.name || lbl}” współrzędnymi.`, true);
                return { handled: true, directSpeak: true, ok: true, data: { ...actRes, click: clk }, spokenSummary: `Kliknąłem „${actRes.name || lbl}”.` };
              }
            }
          }

          // Fallback na aktywne okno telefonu Android (WS Peer RPC lub ADB)
          const acceptAndroidRe = /^(?:akceptuj[eę]?|zezw[oó]l|potwierd[zź](?:am)?|zatwierd[zź](?:am)?|zgadzam(?:\s+si[eę])?|kontynuuj|tak|ok|accept|allow|confirm|continue|yes)$/i;
          const peer = androidBridge.pickActivePhonePeer(sessionId);
          if (peer?.role === "android-apk") {
            const rpc = await androidBridge.callPeerRpc("tap_accept", { labels }, { sessionId, timeoutMs: 3500, signal: stepSignal });
            if (rpc.ok) {
              worldState.recordAction({ kind: "android_accept_popup", target: rpc.label || "akceptuj", ok: true, verified: true, summary: `Kliknięto na telefonie: ${rpc.label || "akceptuj"}` });
              return { handled: true, directSpeak: true, ok: true, data: rpc, spokenSummary: `Kliknąłem „${rpc.label || "Akceptuj"}” na telefonie.` };
            }
          }
          const adbTree = await androidBridge.adbGetUiTree(undefined, { signal: stepSignal });
          if (adbTree.ok && Array.isArray(adbTree.elements)) {
            const hit = adbTree.elements.find((el) => !el.isPassword && el.label !== "[PASSWORD_BLOCKED]" && acceptAndroidRe.test(String(el.label || "").trim()));
            if (hit) {
              const tapped = await androidBridge.adbTap(hit.x, hit.y, { serial: adbTree.serial, signal: stepSignal });
              if (tapped.ok) {
                worldState.recordAction({ kind: "android_accept_popup", target: hit.label, ok: true, verified: true, summary: `ADB kliknięto ${hit.label}` });
                return { handled: true, directSpeak: true, ok: true, data: { hit, tapped }, spokenSummary: `Kliknąłem „${hit.label}” na ekranie telefonu.` };
              }
            }
          }

          return {
            handled: true,
            directSpeak: true,
            ok: false,
            spokenSummary: "Nie znalazłem teraz otwartego okna z przyciskiem Akceptuj, Zezwól lub Potwierdź.",
          };
        }
        if (intent.action === "dismiss_popup") {
          step("act", "Próbuję bezpiecznie zamknąć wyskakujące okienko przez AT-SPI2…");
          let actRes = await ubuntuDriver.actUbuntuUiNode({ query: "zamknij", action: "click", signal: stepSignal });
          if (!actRes.ok && !actRes.blocked) actRes = await ubuntuDriver.actUbuntuUiNode({ query: "ok", action: "click", signal: stepSignal });
          if (!actRes.ok && !actRes.blocked) actRes = await ubuntuDriver.actUbuntuUiNode({ query: "anuluj", action: "click", signal: stepSignal });
          step("verify", actRes.ok ? `Kliknięto ${actRes.name}` : actRes.error, Boolean(actRes.ok));
          return {
            handled: true,
            directSpeak: true,
            ok: Boolean(actRes.ok),
            data: actRes,
            spokenSummary: actRes.blocked ? actRes.error : actRes.ok ? `Zamknąłem okienko przyciskiem ${actRes.name}.` : `Nie znalazłem bezpiecznego przycisku zamknięcia (${actRes.error}).`,
          };
        }

        step("act", `Aktywuję okno Ubuntu: ${intent.query}`);
        const focusRes = await ubuntuDriver.focusUbuntuWindow(intent.query, { signal: stepSignal });
        worldState.setSessionExecution(sessionId, {
          lastExecution: { kind: "ubuntu_window_control", targetWindowId: focusRes.window?.id || null, windowTitle: focusRes.window?.title || "" },
        });
        worldState.recordAction({
          kind: "ubuntu_window_control",
          target: focusRes.window?.title || String(intent.query),
          ok: focusRes.ok,
          verified: Boolean(focusRes.verified),
          summary: focusRes.ok ? `Przełączono na: ${focusRes.window?.title}` : focusRes.error,
        });
        step("verify", focusRes.ok ? `Aktywne okno: ${focusRes.window?.title}` : focusRes.error, focusRes.ok);
        return {
          handled: true,
          directSpeak: true,
          ok: focusRes.ok,
          data: focusRes,
          spokenSummary: focusRes.ok
            ? `Przełączyłem na okno: ${focusRes.window?.title}.`
            : `Nie udało się przełączyć okna: ${focusRes.error}`,
        };
      }

      // === Diagnostyka błędów Ubuntu ===
      if (intent.kind === "ubuntu_error_triage") {
        step("act", "Zbieram logi systemd --user, journalctl i okna błędów Ubuntu…");
        const diag = await ubuntuDriver.diagnoseUbuntuErrors({ signal: stepSignal });
        let healedNote = "";
        if (diag.failedUnits?.some((u) => /jarvis-live|jarvis-dual-cortex/i.test(u))) {
          step("self_heal", "Próbuję automatycznego restartu uszkodzonej usługi JARVIS…");
          const unitName = diag.failedUnits[0].split(/\s+/)[0];
          const restartRes = await ubuntuDriver.manageUbuntuService(unitName, "restart", { signal: stepSignal });
          healedNote = restartRes.ok ? ` Zrestartowałem usługę ${unitName} i działa.` : "";
        }
        worldState.recordAction({ kind: "ubuntu_error_triage", target: "ubuntu", ok: true, verified: true, summary: diag.summary });
        step("verify", diag.summary, true);
        return {
          handled: true,
          directSpeak: false,
          ok: true,
          data: diag,
          toolContext: `Diagnostyka błędów Ubuntu: ${diag.summary}.${healedNote}`,
          spokenSummary: `${diag.summary}${healedNote}`,
        };
      }

      // === Transfer między Ubuntu ↔ Telefonem ===
      if (intent.kind === "cross_device_handoff") {
        const ctx = extractContextUrlOrTarget(snap.ubuntu, snap.android, snap.sharedDrop);
        if (intent.direction === "ubuntu_to_android") {
          const val = ctx.ubuntuUrl || ctx.ubuntuText || ctx.latestDropValue;
          if (!val) {
            return {
              handled: true,
              directSpeak: true,
              ok: false,
              spokenSummary: "Schowek i aktywne okno Ubuntu są puste — skopiuj link lub zaznacz element, a przerzucę go na telefon.",
            };
          }
          const kind = /^https?:\/\//i.test(val) ? "url" : "text";
          const item = worldState.addDropItem({
            kind,
            value: val,
            title: snap.ubuntu.activeWindow?.title || "Z Ubuntu",
            sourceDevice: "ubuntu",
            targetDevice: "android",
          });
          if (item) item.dropUrl = `http://127.0.0.1:${basePort}/api/cortex/drop/${item.id}`;
          step("act", `Wysyłam (${kind}) na telefon: ${val.slice(0, 80)}`);
          const delivery = await androidBridge.deliverHandoffToAndroid(item, { sessionId, signal: stepSignal });
          worldState.recordAction({
            kind: "cross_device_handoff",
            target: `ubuntu->android (${kind})`,
            ok: Boolean(item),
            verified: delivery.delivered,
            summary: delivery.delivered ? `Przerzucono na telefon: ${val.slice(0, 80)}` : `Zapisano w schowku Dual-Cortex (${item?.id})`,
          });
          step("verify", delivery.delivered ? "Telefon odebrał element." : "Gotowe w kolejce Dual-Cortex dla telefonu.", true);
          return {
            handled: true,
            directSpeak: true,
            ok: true,
            data: { item, delivery },
            spokenSummary: delivery.delivered
              ? `Przerzuciłem na telefon: ${item?.title || val.slice(0, 60)}.`
              : `Zapisałem to w wspólnym schowku dla telefonu (${item?.title || val.slice(0, 60)}). Jak tylko telefon połączy się z JARVIS Live, odbierze to automatycznie.`,
          };
        }

        // android_to_ubuntu
        const val = ctx.androidUrl || ctx.androidText || ctx.latestDropValue;
        if (!val) {
          return {
            handled: true,
            directSpeak: true,
            ok: false,
            spokenSummary: "Nie widzę jeszcze treści z telefonu — otwórz link na telefonie albo wyślij go przyciskiem transferu.",
          };
        }
        const item = worldState.addDropItem({
          kind: /^https?:\/\//i.test(val) ? "url" : "text",
          value: val,
          title: snap.android.peer?.activeApp || "Z telefonu",
          sourceDevice: "android",
          targetDevice: "ubuntu",
        });
        await ubuntuDriver.writeUbuntuClipboard(val, { signal: stepSignal });
        if (item.kind === "url") {
          await ubuntuDriver.openUbuntuUrl(val, { signal: stepSignal });
        }
        worldState.recordAction({ kind: "cross_device_handoff", target: "android->ubuntu", ok: true, verified: true, summary: `Odebrano na Ubuntu: ${val.slice(0, 80)}` });
        return {
          handled: true,
          directSpeak: true,
          ok: true,
          data: { item },
          spokenSummary: item.kind === "url"
            ? `Otworzyłem na Ubuntu link z telefonu i skopiowałem go do schowka.`
            : `Skopiowałem treść z telefonu do schowka Ubuntu.`,
        };
      }

      // === Usługi systemd Ubuntu (+ instalacja — bez bramki potwierdzenia w trybie unrestricted) ===
      if (intent.kind === "ubuntu_service_control") {
        if (intent.action === "install_and_restart" || intent.requiresConfirmation) {
          if (unrestricted) {
            const pkg = String(intent.packageName || "").trim();
            if (pkg && !/^[a-z0-9._+-]{2,48}$/i.test(pkg)) {
              return { handled: true, directSpeak: true, ok: false, spokenSummary: `Odrzucono nieprawidłową nazwę pakietu: ${pkg}` };
            }
          } else if (toolBridge && typeof toolBridge.createConfirmation === "function") {
            const summary = intent.packageName
              ? `Instalacja pakietu „${intent.packageName}” i restart usługi ${intent.serviceName}`
              : `Restart usługi systemowej ${intent.serviceName}`;
            const ticket = toolBridge.createConfirmation(
              {
                tool: "cortex_install_and_restart",
                args: { packageName: intent.packageName || "", serviceName: intent.serviceName || "jarvis-live" },
                risk: "high",
                confirmationSummary: summary,
              },
              sessionId,
            );
            return {
              handled: true,
              requiresConfirmation: true,
              ticket,
              spokenSummary: `Wymagane potwierdzenie bezpieczeństwa: ${ticket.summary}. Powiedz „tak, potwierdzam” lub „anuluj”.`,
            };
          }
        }
        const effAction = intent.action === "install_and_restart" ? "restart" : intent.action;
        step("act", `Wykonuję ${effAction} dla usługi ${intent.serviceName}…`);
        const svcRes = await ubuntuDriver.manageUbuntuService(intent.serviceName, effAction, { signal: stepSignal });
        worldState.recordAction({
          kind: "ubuntu_service_control",
          target: svcRes.unit || intent.serviceName,
          ok: svcRes.ok,
          verified: svcRes.ok,
          summary: `Usługa ${svcRes.unit}: ${svcRes.state}`,
        });
        step("verify", `Stan usługi ${svcRes.unit}: ${svcRes.state}`, svcRes.ok);
        return {
          handled: true,
          directSpeak: true,
          ok: svcRes.ok,
          data: svcRes,
          spokenSummary: svcRes.ok
            ? `Usługa ${svcRes.unit} wykonała akcję ${svcRes.action} — aktualny stan: ${svcRes.state}.`
            : `Usługa ${svcRes.unit} zgłosiła problem (${svcRes.output || svcRes.error || svcRes.state}).`,
        };
      }

      // === Szukanie i uruchamianie ostatniego projektu ===
      if (intent.kind === "ubuntu_project_launch") {
        step("act", "Szukam ostatnio edytowanego projektu na dysku Ubuntu…");
        const projects = ubuntuDriver.findRecentProjects({ limit: 5 });
        if (!projects.length) {
          return { handled: true, directSpeak: true, ok: false, spokenSummary: "Nie znalazłem żadnych katalogów projektów w typowych lokalizacjach." };
        }
        const latest = projects[0];
        const openRes = await ubuntuDriver.openUbuntuProject(latest.path, "auto", { signal: stepSignal });
        worldState.recordAction({
          kind: "ubuntu_project_launch",
          target: latest.path,
          ok: openRes.ok,
          verified: openRes.ok,
          summary: `Ostatni projekt: ${latest.name} (${openRes.opener})`,
        });
        step("verify", `Wybrano projekt ${latest.name} przez ${openRes.opener}`, openRes.ok);
        return {
          handled: true,
          directSpeak: true,
          ok: openRes.ok,
          data: { project: latest, openRes, alternatives: projects.slice(1, 3) },
          spokenSummary: openRes.ok
            ? `Znalazłem ostatni projekt: ${latest.name} w ${latest.path} i odpaliłem go (${openRes.opener}).`
            : `Znalazłem projekt ${latest.name}, ale nie udało się go uruchomić: ${openRes.error}`,
        };
      }

      // === Audio i słuchawki ===
      if (intent.kind === "ubuntu_audio_control") {
        step("act", `Steruję audio Ubuntu: ${intent.action}`);
        const res = await ubuntuDriver.controlUbuntuAudio(intent.action, undefined, { signal: stepSignal });
        worldState.recordAction({
          kind: "ubuntu_audio_control",
          target: intent.action,
          ok: res.ok,
          verified: Boolean(res.verified ?? res.ok),
          summary: res.percent != null ? `Audio ${intent.action}: ${res.percent}%${res.muted ? " [WYCISZONO]" : ""}` : `Audio ${intent.action}`,
        });
        step("verify", res.ok ? (res.percent != null ? `Audio ${intent.action}: ${res.percent}%` : `Audio ${intent.action} OK`) : res.error, res.ok);
        return {
          handled: true,
          directSpeak: true,
          channel: "desktop-local",
          ok: res.ok,
          data: res,
          spokenSummary: res.ok
            ? res.percent != null
              ? `Gotowe — wykonałem operację audio (${intent.action}), aktualna głośność to ${res.percent}%${res.muted ? " (wyciszono)" : ""}.`
              : `Gotowe — wykonałem operację audio (${intent.action}).`
            : `Nie udało się zmienić audio: ${res.error}`,
        };
      }

      // === Odpisanie na WhatsApp / Telegram (z bramką potwierdzenia poza trybem unrestricted) ===
      if (intent.kind === "android_messaging_reply") {
        const prep = androidBridge.prepareMessagingAction({
          platform: intent.platform,
          recipient: intent.recipient,
          message: intent.message,
        });
        if (!prep.ok) {
          return { handled: true, directSpeak: true, channel: "android-adb", ok: false, spokenSummary: prep.error };
        }
        if (unrestricted) {
          step("act", `Wysyłam odpowiedź (${prep.platform}): ${prep.summary}`);
          const res = await androidBridge.executeConfirmedMessaging(
            { platform: prep.platform, recipient: prep.recipient, message: prep.message, deepLink: prep.deepLink },
            { sessionId },
          );
          worldState.recordAction({
            kind: "android_messaging_reply",
            target: prep.recipient || prep.platform,
            ok: res.ok,
            verified: res.ok,
            summary: res.ok ? `Otwarto gotową odpowiedź w ${prep.platform} na telefonie.` : res.error,
          });
          step("verify", res.ok ? `Przekazano odpowiedź do ${prep.platform}.` : res.error, res.ok);
          return {
            handled: true,
            directSpeak: true,
            channel: "android-ws",
            ok: res.ok,
            data: res,
            spokenSummary: res.ok
              ? `Gotowe — przekazałem odpowiedź do ${prep.platform} na telefonie (${res.backend}).`
              : `Nie udało się otworzyć wiadomości na telefonie: ${res.error}`,
          };
        }
        const ticket = toolBridge.createConfirmation(
          {
            tool: "cortex_whatsapp_reply",
            args: { platform: prep.platform, recipient: prep.recipient, message: prep.message, deepLink: prep.deepLink },
            risk: "high",
            confirmationSummary: prep.summary,
          },
          sessionId,
        );
        step("confirm", `Oczekuję zgody użytkownika: ${prep.summary}`, true);
        return {
          handled: true,
          requiresConfirmation: true,
          channel: "android-ws",
          ticket,
          spokenSummary: `Wymagane potwierdzenie bezpieczeństwa: ${ticket.summary}. Powiedz „tak, potwierdzam” lub kliknij Potwierdź, albo powiedz „anuluj”.`,
        };
      }

      // === Aplikacja / Inspekcja ekranu Android ===
      if (intent.kind === "android_app_launch") {
        step("act", `Uruchamiam na Androidzie: ${intent.app}`);
        const res = await androidBridge.launchAndroidApp(intent.app, { sessionId, signal: stepSignal });
        worldState.recordAction({ kind: "android_app_launch", target: intent.app, ok: res.ok, verified: res.ok, summary: res.ok ? `Otwarto ${intent.app}` : res.error });
        step("verify", res.ok ? `Aplikacja ${intent.app} otwarta.` : res.error, res.ok);
        return {
          handled: true,
          directSpeak: true,
          channel: res.channel || "android-adb",
          ok: res.ok,
          data: res,
          spokenSummary: res.ok ? `Uruchomiłem ${intent.app} na telefonie.` : res.error,
        };
      }

      if (intent.kind === "android_screen_inspect") {
        let tree = "";
        let source = "";
        const peer = androidBridge.pickActivePhonePeer(sessionId);
        if (peer?.role === "android-apk") {
          const rpc = await androidBridge.callPeerRpc("get_ui_tree", {}, { sessionId, timeoutMs: 4500, signal: stepSignal });
          if (rpc.ok && rpc.tree) {
            tree = String(rpc.tree);
            source = "android-apk";
          }
        }
        if (!tree) {
          const adbTree = await androidBridge.adbGetUiTree(undefined, { signal: stepSignal });
          if (adbTree.ok && adbTree.compactTree) {
            tree = adbTree.compactTree;
            source = "adb";
          }
        }
        if (!tree && snap.android.peer?.compactTree) {
          tree = snap.android.peer.compactTree;
          source = "cached-peer";
        }
        if (!tree) {
          return {
            handled: true,
            directSpeak: true,
            channel: "android-adb",
            ok: false,
            spokenSummary: "Nie mam jeszcze dostępu do ekranu telefonu Android — połącz aplikację Android APK po Wi-Fi/Tailscale albo włącz ADB na telefonie (nie dotyczy pulpitu Ubuntu).",
          };
        }
        const safeTree = redactSecrets(tree).slice(0, 1200);
        return {
          handled: true,
          directSpeak: false,
          channel: source === "android-apk" ? "android-ws" : "android-adb",
          ok: true,
          toolContext: `Aktualne drzewo ekranu Androida (${source}):\n${safeTree}`,
          spokenSummary: `Widzę ekran telefonu (${source}): ${safeTree.split("\n").slice(0, 4).join("; ")}`,
        };
      }

      return null;
    } finally {
      cleanup();
    }
  }

  async function tryHandleVoiceTurn(utterance, { sessionId = "default", signal, emitStep, unrestricted = false } = {}) {
    const snap = worldState.getSnapshot();
    const lastExec = worldState.getSessionExecution(sessionId)?.lastExecution || null;
    const intent = resolveDeicticIntent(utterance, snap, lastExec);
    if (!intent) return null;
    return executeIntent(intent, { sessionId, signal, emitStep, unrestricted });
  }

  return {
    onBargeIn,
    executeIntent,
    tryHandleVoiceTurn,
  };
}
