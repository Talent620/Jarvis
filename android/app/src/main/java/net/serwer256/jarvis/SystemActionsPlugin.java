package net.serwer256.jarvis;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.telephony.SmsManager;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Most JS → Android "Phone Use" Agent + bezpośrednie akcje telefonu A→Z:
 * - eksport skompresowanego drzewa ekranu UI ([id] Role "Label" (x,y)),
 * - akcje tapById, typeText, scroll, back, openApp w pętli Check-then-Act,
 * - bezpośrednie wysyłanie SMS (SmsManager) i dzwonienie (ACTION_CALL) po jednorazowej zgodzie,
 * - twardy RiskGuard: natywne okno potwierdzenia AlertDialog dla money/security/delete/send
 *   oraz całkowity zakaz odczytu/wpisywania pól haseł.
 */
@CapacitorPlugin(
    name = "SystemActions",
    permissions = {
        @Permission(alias = "sms", strings = { Manifest.permission.SEND_SMS }),
        @Permission(alias = "call", strings = { Manifest.permission.CALL_PHONE })
    }
)
public class SystemActionsPlugin extends Plugin {

    private void okResult(PluginCall call, boolean ok) {
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }

    private void resolveActionResult(PluginCall call, JarvisAccessibilityService.ActionResult res) {
        JSObject r = new JSObject();
        r.put("ok", res.ok);
        r.put("aborted", res.aborted);
        r.put("blocked", res.blocked);
        r.put("detail", res.detail);
        call.resolve(r);
    }

    /**
     * Wymusza natywne okno potwierdzenia AlertDialog dla akcji sklasyfikowanej przez RiskGuard.
     * Fail-closed: brak aktywności → odmawia wykonania zamiast przepuszczać po cichu.
     */
    private void confirmWithRiskGuard(PluginCall call, String riskCategory, String summary, Runnable onApproved) {
        Activity act = getActivity();
        if (act == null || act.isFinishing()) {
            JSObject r = new JSObject();
            r.put("ok", false);
            r.put("blocked", true);
            r.put("riskCategory", riskCategory);
            r.put("detail", "RiskGuard (" + riskCategory + "): brak okna aplikacji do potwierdzenia — przerwano (fail-closed).");
            call.resolve(r);
            return;
        }
        act.runOnUiThread(() -> {
            try {
                new AlertDialog.Builder(act)
                    .setTitle("🛡 RiskGuard — " + RiskGuard.describeCategory(riskCategory))
                    .setMessage(summary + "\n\nCzy na pewno zezwalasz JARVIS-owi na wykonanie tej akcji?")
                    .setCancelable(false)
                    .setPositiveButton("Zezwól", (d, w) -> onApproved.run())
                    .setNegativeButton("Anuluj", (d, w) -> {
                        JSObject r = new JSObject();
                        r.put("ok", false);
                        r.put("blocked", true);
                        r.put("riskCategory", riskCategory);
                        r.put("detail", "Użytkownik odrzucił akcję RiskGuard (" + riskCategory + ").");
                        call.resolve(r);
                    })
                    .show();
            } catch (Exception e) {
                JSObject r = new JSObject();
                r.put("ok", false);
                r.put("blocked", true);
                r.put("riskCategory", riskCategory);
                r.put("detail", "RiskGuard: błąd okna potwierdzenia — przerwano.");
                call.resolve(r);
            }
        });
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("enabled", JarvisAccessibilityService.isEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception ignored) { }
        call.resolve();
    }

    @PluginMethod
    public void getUiTree(PluginCall call) {
        JarvisAccessibilityService s = JarvisAccessibilityService.get();
        JSObject r = new JSObject();
        if (s == null) {
            r.put("ok", false);
            r.put("detail", "Usługa Dostępności JARVIS jest wyłączona.");
            call.resolve(r);
            return;
        }
        JarvisAccessibilityService.UiSnapshot snap = s.captureUiTree();
        if (snap == null) {
            r.put("ok", false);
            r.put("detail", "Brak aktywnego okna do odczytu.");
            call.resolve(r);
            return;
        }
        r.put("ok", true);
        r.put("packageName", snap.packageName);
        r.put("signature", snap.signature);
        r.put("count", snap.elements.size());
        r.put("tree", snap.compactTree);
        call.resolve(r);
    }

    @PluginMethod
    public void tapById(PluginCall call) {
        JarvisAccessibilityService s = JarvisAccessibilityService.get();
        if (s == null) {
            resolveActionResult(call, JarvisAccessibilityService.ActionResult.fail("Usługa Dostępności wyłączona."));
            return;
        }
        Integer id = call.getInt("id");
        if (id == null || id <= 0) {
            resolveActionResult(call, JarvisAccessibilityService.ActionResult.fail("Brak poprawnego id elementu."));
            return;
        }
        String expectedSignature = call.getString("expectedSignature", "");
        String expectedLabel = call.getString("expectedLabel", "");

        // Wstępny odczyt do klasyfikacji RiskGuard PRZED wykonaniem akcji.
        JarvisAccessibilityService.UiSnapshot snap = s.captureUiTree();
        if (snap == null) {
            resolveActionResult(call, JarvisAccessibilityService.ActionResult.fail("Brak aktywnego ekranu."));
            return;
        }
        JarvisAccessibilityService.UiElement el = snap.findById(id);
        if (el == null) {
            resolveActionResult(call, JarvisAccessibilityService.ActionResult.abort("Element [" + id + "] nie istnieje na ekranie."));
            return;
        }
        if (el.password) {
            resolveActionResult(call, JarvisAccessibilityService.ActionResult.block("Zablokowano przez RiskGuard: pole hasła."));
            return;
        }
        String riskCat = RiskGuard.classify(el.label, el.packageName, expectedLabel);
        if (riskCat != null) {
            confirmWithRiskGuard(
                call,
                riskCat,
                "Kliknięcie elementu [" + id + "] " + el.role + " \"" + el.label + "\" w aplikacji " + el.packageName,
                () -> resolveActionResult(call, s.tapById(id, expectedSignature, expectedLabel))
            );
            return;
        }
        resolveActionResult(call, s.tapById(id, expectedSignature, expectedLabel));
    }

    @PluginMethod
    public void type(PluginCall call) {
        JarvisAccessibilityService s = JarvisAccessibilityService.get();
        if (s == null) {
            resolveActionResult(call, JarvisAccessibilityService.ActionResult.fail("Usługa Dostępności wyłączona."));
            return;
        }
        String text = call.getString("text", "");
        Integer id = call.getInt("id");
        String expectedSignature = call.getString("expectedSignature", "");

        JarvisAccessibilityService.UiSnapshot snap = s.captureUiTree();
        String pkg = snap != null ? snap.packageName : "";
        String lbl = (snap != null && id != null && snap.findById(id) != null) ? snap.findById(id).label : "";
        String riskCat = RiskGuard.classify(lbl, pkg, "");
        if (RiskGuard.CAT_MONEY.equals(riskCat) || RiskGuard.CAT_SECURITY.equals(riskCat)) {
            confirmWithRiskGuard(
                call,
                riskCat,
                "Wpisanie tekstu w aplikacji " + pkg + (lbl.isEmpty() ? "" : " (pole: \"" + lbl + "\")"),
                () -> resolveActionResult(call, s.typeTextVerified(text, id, expectedSignature))
            );
            return;
        }
        resolveActionResult(call, s.typeTextVerified(text, id, expectedSignature));
    }

    @PluginMethod
    public void scroll(PluginCall call) {
        JarvisAccessibilityService s = JarvisAccessibilityService.get();
        if (s == null) {
            resolveActionResult(call, JarvisAccessibilityService.ActionResult.fail("Usługa Dostępności wyłączona."));
            return;
        }
        String direction = call.getString("direction", "down");
        Integer id = call.getInt("id");
        String expectedSignature = call.getString("expectedSignature", "");
        resolveActionResult(call, s.scroll(direction, id, expectedSignature));
    }

    @PluginMethod
    public void back(PluginCall call) {
        JarvisAccessibilityService s = JarvisAccessibilityService.get();
        okResult(call, s != null && s.back());
    }

    @PluginMethod
    public void tap(PluginCall call) {
        JarvisAccessibilityService s = JarvisAccessibilityService.get();
        Double x = call.getDouble("x");
        Double y = call.getDouble("y");
        if (s == null || x == null || y == null) {
            okResult(call, false);
            return;
        }
        JarvisAccessibilityService.UiSnapshot snap = s.captureUiTree();
        if (snap != null) {
            for (JarvisAccessibilityService.UiElement el : snap.elements) {
                if (el.password) {
                    okResult(call, false);
                    return;
                }
            }
            String pkgRisk = RiskGuard.classify("", snap.packageName, "");
            if (RiskGuard.CAT_MONEY.equals(pkgRisk) || RiskGuard.CAT_SECURITY.equals(pkgRisk)) {
                confirmWithRiskGuard(
                    call,
                    pkgRisk,
                    "Surowe dotknięcie współrzędnych (" + x.intValue() + ", " + y.intValue() + ") w aplikacji " + snap.packageName,
                    () -> okResult(call, s.tap(x.floatValue(), y.floatValue()))
                );
                return;
            }
        }
        okResult(call, s.tap(x.floatValue(), y.floatValue()));
    }

    @PluginMethod
    public void global(PluginCall call) {
        JarvisAccessibilityService s = JarvisAccessibilityService.get();
        String action = call.getString("action", "back");
        okResult(call, s != null && s.global(action));
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        String name = call.getString("name", "");
        String riskCat = RiskGuard.classify(name, "", "");
        if (RiskGuard.CAT_MONEY.equals(riskCat) || RiskGuard.CAT_SECURITY.equals(riskCat)) {
            confirmWithRiskGuard(
                call,
                riskCat,
                "Otwarcie aplikacji wysokiego ryzyka: \"" + name + "\"",
                () -> doOpenApp(call, name)
            );
            return;
        }
        doOpenApp(call, name);
    }

    private void doOpenApp(PluginCall call, String name) {
        JSObject r = new JSObject();
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkg = resolvePackage(pm, name == null ? "" : name);
            if (pkg == null) { r.put("ok", false); r.put("detail", "Nie znalazłem aplikacji: " + name); call.resolve(r); return; }
            Intent launch = pm.getLaunchIntentForPackage(pkg);
            if (launch == null) { r.put("ok", false); r.put("detail", "Nie można otworzyć: " + name); call.resolve(r); return; }
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(launch);
            r.put("ok", true);
        } catch (Exception e) {
            r.put("ok", false);
            r.put("detail", e.getMessage());
        }
        call.resolve(r);
    }

    private String resolvePackage(PackageManager pm, String name) {
        String q = name.toLowerCase().trim();
        if (q.isEmpty()) return null;
        String fallback = null;
        // 1) Najpierw widoczne aktywności LAUNCHER (działa na Android 11–16 także bez QUERY_ALL_PACKAGES).
        try {
            Intent main = new Intent(Intent.ACTION_MAIN);
            main.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> resolved = pm.queryIntentActivities(main, 0);
            for (ResolveInfo ri : resolved) {
                if (ri.activityInfo == null) continue;
                CharSequence label = ri.loadLabel(pm);
                String lbl = label == null ? "" : label.toString().toLowerCase();
                String pkg = ri.activityInfo.packageName;
                if (lbl.equals(q)) return pkg;
                if (fallback == null && (lbl.contains(q) || pkg.toLowerCase().contains(q))) fallback = pkg;
            }
        } catch (Exception ignored) { }
        if (fallback != null) return fallback;
        // 2) Fallback na getInstalledApplications.
        for (ApplicationInfo ai : pm.getInstalledApplications(0)) {
            CharSequence label = pm.getApplicationLabel(ai);
            String lbl = label == null ? "" : label.toString().toLowerCase();
            if (lbl.equals(q)) return ai.packageName;
            if (fallback == null && (lbl.contains(q) || ai.packageName.toLowerCase().contains(q))) fallback = ai.packageName;
        }
        return fallback;
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String section = call.getString("section", "");
        String action = Settings.ACTION_SETTINGS;
        if (section != null) {
            switch (section.toLowerCase()) {
                case "wifi": action = Settings.ACTION_WIFI_SETTINGS; break;
                case "bluetooth": action = Settings.ACTION_BLUETOOTH_SETTINGS; break;
                case "sound": action = Settings.ACTION_SOUND_SETTINGS; break;
                case "display": action = Settings.ACTION_DISPLAY_SETTINGS; break;
                case "location": action = Settings.ACTION_LOCATION_SOURCE_SETTINGS; break;
                case "battery": action = Settings.ACTION_BATTERY_SAVER_SETTINGS; break;
                case "apps": action = Settings.ACTION_APPLICATION_SETTINGS; break;
                default: action = Settings.ACTION_SETTINGS; break;
            }
        }
        boolean ok = true;
        try {
            Intent i = new Intent(action);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) { ok = false; }
        okResult(call, ok);
    }

    @PluginMethod
    public void launch(PluginCall call) {
        String uri = call.getString("uri", "");
        if (uri == null || uri.trim().isEmpty()) {
            okResult(call, false);
            return;
        }
        Uri parsed = Uri.parse(uri.trim());
        String scheme = parsed.getScheme() == null ? "" : parsed.getScheme().toLowerCase();
        // Blokuj niebezpieczne schematy lokalnych plików / intent:// injection.
        if (!scheme.equals("https") && !scheme.equals("http") && !scheme.equals("tel") && !scheme.equals("smsto") && !scheme.equals("sms") && !scheme.equals("mailto")) {
            okResult(call, false);
            return;
        }
        String riskCat = (scheme.equals("tel") || scheme.equals("smsto") || scheme.equals("sms") || scheme.equals("mailto"))
            ? RiskGuard.CAT_SEND
            : RiskGuard.classify(uri, "", "");
        if (riskCat != null) {
            confirmWithRiskGuard(
                call,
                riskCat,
                "Uruchomienie zewnętrznego odnośnika URI: " + uri,
                () -> doLaunchUri(call, parsed)
            );
            return;
        }
        doLaunchUri(call, parsed);
    }

    private void doLaunchUri(PluginCall call, Uri parsed) {
        boolean ok = true;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, parsed);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) { ok = false; }
        okResult(call, ok);
    }

    // === Bezpośrednie akcje telefonu A→Z (SMS via SmsManager, połączenia via ACTION_CALL) ===

    private static final Set<String> EMERGENCY_NUMBERS = new HashSet<>(Arrays.asList(
        "112", "997", "998", "999", "911", "986", "985", "984"
    ));

    private String cleanPhoneNumber(String raw) {
        if (raw == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c >= '0' && c <= '9') sb.append(c);
            else if (c == '+' && sb.length() == 0) sb.append(c);
        }
        return sb.toString();
    }

    private String digitsOnly(String cleaned) {
        return cleaned.startsWith("+") ? cleaned.substring(1) : cleaned;
    }

    private boolean isEmergencyNumber(String cleaned) {
        return EMERGENCY_NUMBERS.contains(digitsOnly(cleaned));
    }

    private boolean isShortCodeOrPremiumSms(String cleaned) {
        String d = digitsOnly(cleaned);
        return d.length() < 7;
    }

    private boolean hasPerm(String permission) {
        Context ctx = getContext();
        return ctx != null && ContextCompat.checkSelfPermission(ctx, permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasTelephonyFeature() {
        Context ctx = getContext();
        return ctx != null && ctx.getPackageManager() != null
            && ctx.getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY);
    }

    private JSObject buildCapabilitiesObject() {
        JSObject r = new JSObject();
        r.put("hasTelephony", hasTelephonyFeature());
        r.put("canDirectSms", hasPerm(Manifest.permission.SEND_SMS));
        r.put("canDirectCall", hasPerm(Manifest.permission.CALL_PHONE));
        r.put("sdkInt", Build.VERSION.SDK_INT);
        r.put("accessibilityEnabled", JarvisAccessibilityService.isEnabled());
        return r;
    }

    @PluginMethod
    public void getDirectCapabilities(PluginCall call) {
        call.resolve(buildCapabilitiesObject());
    }

    @PluginMethod
    public void requestDirectPermissions(PluginCall call) {
        if (hasPerm(Manifest.permission.SEND_SMS) && hasPerm(Manifest.permission.CALL_PHONE)) {
            call.resolve(buildCapabilitiesObject());
            return;
        }
        requestPermissionForAliases(new String[] { "sms", "call" }, call, "directPermsCallback");
    }

    @PermissionCallback
    private void directPermsCallback(PluginCall call) {
        JSObject r = buildCapabilitiesObject();
        r.put("needsRestrictedUnlock", Build.VERSION.SDK_INT >= 35 && !hasPerm(Manifest.permission.SEND_SMS));
        call.resolve(r);
    }

    @PluginMethod
    public void openAppPermissions(PluginCall call) {
        boolean ok = true;
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            i.setData(Uri.fromParts("package", getContext().getPackageName(), null));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            ok = false;
        }
        okResult(call, ok);
    }

    @PluginMethod
    public void sendSmsDirect(PluginCall call) {
        String number = cleanPhoneNumber(call.getString("number", ""));
        String body = call.getString("body", "");
        if (body == null) body = "";
        boolean allowPrompt = !Boolean.FALSE.equals(call.getBoolean("allowPrompt", true));

        if (number.isEmpty()) {
            JSObject r = new JSObject();
            r.put("ok", false);
            r.put("sentDirect", false);
            r.put("detail", "Brak poprawnego numeru telefonu.");
            call.resolve(r);
            return;
        }

        // Bezpieczeństwo: pusta treść, numery alarmowe i krótkie numery premium (<7 cyfr) zawsze przez systemowy edytor SMS.
        if (body.trim().isEmpty() || isEmergencyNumber(number) || isShortCodeOrPremiumSms(number)) {
            boolean opened = openSmsComposer(number, body);
            JSObject r = new JSObject();
            r.put("ok", opened);
            r.put("sentDirect", false);
            r.put("fallbackOpened", opened);
            r.put("detail", opened ? "Otwarto edytor SMS dla bezpieczeństwa (krótki numer lub pusta treść)." : "Nie udało się otworzyć aplikacji SMS.");
            call.resolve(r);
            return;
        }

        if (hasPerm(Manifest.permission.SEND_SMS)) {
            executeDirectSms(call, number, body);
            return;
        }

        if (allowPrompt) {
            requestPermissionForAlias("sms", call, "smsPermCallback");
            return;
        }

        resolveSmsFallback(call, number, body, "Brak uprawnienia SEND_SMS.");
    }

    @PermissionCallback
    private void smsPermCallback(PluginCall call) {
        String number = cleanPhoneNumber(call.getString("number", ""));
        String body = call.getString("body", "");
        if (body == null) body = "";
        if (getPermissionState("sms") == PermissionState.GRANTED || hasPerm(Manifest.permission.SEND_SMS)) {
            executeDirectSms(call, number, body);
        } else {
            resolveSmsFallback(call, number, body, "Brak uprawnienia SMS w systemie Android.");
        }
    }

    private void resolveSmsFallback(PluginCall call, String number, String body, String reason) {
        boolean opened = openSmsComposer(number, body);
        JSObject r = new JSObject();
        r.put("ok", opened);
        r.put("sentDirect", false);
        r.put("fallbackOpened", opened);
        r.put("needsRestrictedUnlock", Build.VERSION.SDK_INT >= 35);
        r.put("detail", reason);
        call.resolve(r);
    }

    private boolean openSmsComposer(String number, String body) {
        try {
            Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(number)));
            if (body != null && !body.isEmpty()) {
                intent.putExtra("sms_body", body);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            return true;
        } catch (Exception e) {
            try {
                String uri = "sms:" + Uri.encode(number) + (body != null && !body.isEmpty() ? "?body=" + Uri.encode(body) : "");
                Intent fallback = new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void executeDirectSms(PluginCall call, String number, String body) {
        Context appCtx = getContext().getApplicationContext();
        try {
            SmsManager smsManager = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                smsManager = appCtx.getSystemService(SmsManager.class);
            }
            if (smsManager == null) {
                smsManager = SmsManager.getDefault();
            }
            if (smsManager == null) {
                resolveSmsFallback(call, number, body, "Brak modułu SMS na urządzeniu.");
                return;
            }

            ArrayList<String> parts = smsManager.divideMessage(body);
            if (parts == null || parts.isEmpty()) {
                parts = new ArrayList<>();
                parts.add(body);
            }

            final int totalParts = parts.size();
            final String sentAction = "net.serwer256.jarvis.SMS_SENT_" + System.nanoTime();
            final AtomicInteger remaining = new AtomicInteger(totalParts);
            final AtomicInteger firstErr = new AtomicInteger(Activity.RESULT_OK);
            final AtomicBoolean done = new AtomicBoolean(false);
            final Handler handler = new Handler(Looper.getMainLooper());

            final BroadcastReceiver receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    int code = getResultCode();
                    if (code != Activity.RESULT_OK) {
                        firstErr.compareAndSet(Activity.RESULT_OK, code);
                    }
                    if (remaining.decrementAndGet() <= 0 && done.compareAndSet(false, true)) {
                        try { appCtx.unregisterReceiver(this); } catch (Exception ignored) { }
                        JSObject r = new JSObject();
                        int err = firstErr.get();
                        if (err == Activity.RESULT_OK) {
                            r.put("ok", true);
                            r.put("sentDirect", true);
                            r.put("parts", totalParts);
                            r.put("detail", "SMS wysłany bezpośrednio.");
                        } else {
                            r.put("ok", false);
                            r.put("sentDirect", false);
                            r.put("detail", describeSmsError(err));
                        }
                        call.resolve(r);
                    }
                }
            };

            ContextCompat.registerReceiver(appCtx, receiver, new IntentFilter(sentAction), ContextCompat.RECEIVER_NOT_EXPORTED);

            int piFlags = PendingIntent.FLAG_ONE_SHOT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                piFlags |= PendingIntent.FLAG_IMMUTABLE;
            }

            ArrayList<PendingIntent> sentIntents = new ArrayList<>(totalParts);
            int baseReqCode = (int) (System.currentTimeMillis() & 0x7fffffff);
            for (int i = 0; i < totalParts; i++) {
                Intent sentIntent = new Intent(sentAction);
                sentIntent.setPackage(appCtx.getPackageName());
                sentIntents.add(PendingIntent.getBroadcast(appCtx, baseReqCode + i, sentIntent, piFlags));
            }

            handler.postDelayed(() -> {
                if (done.compareAndSet(false, true)) {
                    try { appCtx.unregisterReceiver(receiver); } catch (Exception ignored) { }
                    JSObject r = new JSObject();
                    r.put("ok", true);
                    r.put("sentDirect", true);
                    r.put("parts", totalParts);
                    r.put("detail", "SMS przekazany do operatora.");
                    call.resolve(r);
                }
            }, 15_000);

            smsManager.sendMultipartTextMessage(number, null, parts, sentIntents, null);
        } catch (SecurityException se) {
            resolveSmsFallback(call, number, body, "Android zablokował bezpośrednie wysyłanie SMS (wymagane uprawnienie).");
        } catch (Exception e) {
            resolveSmsFallback(call, number, body, "Błąd wysyłki bezpośredniej SMS: " + e.getMessage());
        }
    }

    private String describeSmsError(int code) {
        switch (code) {
            case SmsManager.RESULT_ERROR_NO_SERVICE: return "Brak zasięgu sieci komórkowej lub brak karty SIM.";
            case SmsManager.RESULT_ERROR_RADIO_OFF: return "Tryb samolotowy jest włączony (radio wyłączone).";
            case SmsManager.RESULT_ERROR_NULL_PDU: return "Nie udało się zakodować wiadomości SMS.";
            default: return "Operator odrzucił wysyłkę SMS (kod " + code + "). Sprawdź kartę SIM lub saldo.";
        }
    }

    @PluginMethod
    public void makeCallDirect(PluginCall call) {
        String number = cleanPhoneNumber(call.getString("number", ""));
        boolean allowPrompt = !Boolean.FALSE.equals(call.getBoolean("allowPrompt", true));
        if (number.isEmpty()) {
            JSObject r = new JSObject();
            r.put("ok", false);
            r.put("calledDirect", false);
            r.put("detail", "Brak poprawnego numeru telefonu.");
            call.resolve(r);
            return;
        }

        // Numery alarmowe zawsze otwierają dialer (nigdy ciche auto-wybieranie).
        if (isEmergencyNumber(number)) {
            boolean opened = openDialer(number);
            JSObject r = new JSObject();
            r.put("ok", opened);
            r.put("calledDirect", false);
            r.put("fallbackOpened", opened);
            r.put("detail", "Otwarto dialer dla numeru alarmowego.");
            call.resolve(r);
            return;
        }

        if (hasPerm(Manifest.permission.CALL_PHONE)) {
            executeDirectCall(call, number);
            return;
        }

        if (allowPrompt) {
            requestPermissionForAlias("call", call, "callPermCallback");
            return;
        }

        resolveCallFallback(call, number, "Brak uprawnienia CALL_PHONE.");
    }

    @PermissionCallback
    private void callPermCallback(PluginCall call) {
        String number = cleanPhoneNumber(call.getString("number", ""));
        if (getPermissionState("call") == PermissionState.GRANTED || hasPerm(Manifest.permission.CALL_PHONE)) {
            executeDirectCall(call, number);
        } else {
            resolveCallFallback(call, number, "Brak uprawnienia do bezpośredniego dzwonienia.");
        }
    }

    private void executeDirectCall(PluginCall call, String number) {
        try {
            Intent i = new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + Uri.encode(number)));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            JSObject r = new JSObject();
            r.put("ok", true);
            r.put("calledDirect", true);
            r.put("detail", "Połączenie uruchomione bezpośrednio.");
            call.resolve(r);
        } catch (SecurityException se) {
            resolveCallFallback(call, number, "Brak uprawnienia CALL_PHONE — otwarto klawiaturę telefonu.");
        } catch (Exception e) {
            resolveCallFallback(call, number, "Błąd połączenia: " + e.getMessage());
        }
    }

    private void resolveCallFallback(PluginCall call, String number, String reason) {
        boolean opened = openDialer(number);
        JSObject r = new JSObject();
        r.put("ok", opened);
        r.put("calledDirect", false);
        r.put("fallbackOpened", opened);
        r.put("detail", reason);
        call.resolve(r);
    }

    private boolean openDialer(String number) {
        try {
            Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(number)));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
