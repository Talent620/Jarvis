/* global document, window */
// Skrypt izolowanego okna Zero-Context Key Ingestion. Wartość nigdy nie jest logowana ani zwracana.
(function () {
  const api = window.secretIngest;
  const f = document.getElementById("f");
  const v1 = document.getElementById("v1");
  const v2 = document.getElementById("v2");
  const msg = document.getElementById("msg");
  let mode = "secret";

  api.onConfig(function (cfg) {
    mode = cfg.mode || "secret";
    document.getElementById("title").textContent = cfg.title || "Bezpieczne wprowadzanie sekretu";
    document.getElementById("l1").textContent = cfg.label || "Sekret";
    if (cfg.confirm) document.getElementById("secondWrap").hidden = false;
    document.getElementById("ok").textContent = cfg.button || "Zapisz w sejfie";
    v1.focus();
  });

  function wipe() {
    v1.value = "";
    v2.value = "";
  }

  document.getElementById("cancel").addEventListener("click", function () {
    wipe();
    api.cancel();
  });

  f.addEventListener("submit", function (ev) {
    ev.preventDefault();
    const a = v1.value;
    if (!a) {
      msg.textContent = "Pole jest puste.";
      return;
    }
    if (!document.getElementById("secondWrap").hidden && a !== v2.value) {
      msg.textContent = "Wartości się różnią.";
      return;
    }
    if ((mode === "vault-init" || mode === "capsule-password") && a.length < 10) {
      msg.textContent = "Hasło musi mieć co najmniej 10 znaków.";
      return;
    }
    msg.textContent = "Przetwarzanie…";
    api.submit(a).then(function (res) {
      wipe();
      if (res && res.ok) {
        msg.textContent = "Zapisano.";
      } else {
        msg.textContent = (res && res.error) || "Nie udało się.";
      }
    });
  });
})();
