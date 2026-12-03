package net.serwer256.jarvis;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;

/**
 * Natywne rozpoznawanie mowy Androida (SpeechRecognizer) dla WebView APK:
 * - 0 MB pobierania (korzysta z systemowego silnika mowy Google / Samsung w telefonie),
 * - 0 kluczy API, ~150 ms opóźnienia, pełna obsługa języka polskiego i wyników cząstkowych (sttPartial),
 * - tryb pojedynczej wypowiedzi (Czat / Tłumacz) oraz ciągły (Rozmowa Live / Tryb Szefa / Słuchawki).
 */
@CapacitorPlugin(
    name = "NativeSTT",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class NativeSttPlugin extends Plugin {

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer = null;
    private volatile boolean running = false;
    private volatile boolean continuous = false;
    private volatile String currentLang = "pl-PL";
    private int consecutiveErrors = 0;
    private Runnable pendingRestart = null;

    @PluginMethod
    public void isAvailable(PluginCall call) {
        mainHandler.post(() -> {
            boolean ok = false;
            try {
                Context ctx = getContext();
                ok = ctx != null && SpeechRecognizer.isRecognitionAvailable(ctx);
            } catch (Exception ignored) {
            }
            JSObject res = new JSObject();
            res.put("available", ok);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "onMicPermissionResult");
            return;
        }
        beginListening(call);
    }

    @PermissionCallback
    private void onMicPermissionResult(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            JSObject err = new JSObject();
            err.put("code", SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS);
            err.put("message", "Brak zgody na mikrofon — zezwól na mikrofon w ustawieniach telefonu.");
            notifyListeners("sttError", err);
            notifyListeners("sttEnd", new JSObject());
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", "permission_denied");
            call.resolve(res);
            return;
        }
        beginListening(call);
    }

    private void beginListening(PluginCall call) {
        final String lang = call.getString("lang", "pl-PL");
        final boolean cont = Boolean.TRUE.equals(call.getBoolean("continuous", false));
        currentLang = (lang == null || lang.trim().isEmpty()) ? "pl-PL" : lang.trim();
        continuous = cont;
        running = true;
        consecutiveErrors = 0;

        mainHandler.post(() -> {
            cancelPendingRestart();
            Context ctx = getContext();
            if (ctx == null || !SpeechRecognizer.isRecognitionAvailable(ctx)) {
                running = false;
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", "unavailable");
                call.resolve(res);
                return;
            }
            boolean started = startInternal();
            JSObject res = new JSObject();
            res.put("ok", started);
            if (!started) {
                running = false;
                res.put("error", "start_failed");
            }
            call.resolve(res);
        });
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        running = false;
        continuous = false;
        mainHandler.post(() -> {
            cancelPendingRestart();
            destroyRecognizer();
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        });
    }

    private void cancelPendingRestart() {
        if (pendingRestart != null) {
            mainHandler.removeCallbacks(pendingRestart);
            pendingRestart = null;
        }
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            try {
                recognizer.stopListening();
            } catch (Exception ignored) {
            }
            try {
                recognizer.cancel();
            } catch (Exception ignored) {
            }
            try {
                recognizer.destroy();
            } catch (Exception ignored) {
            }
            recognizer = null;
        }
    }

    private boolean startInternal() {
        if (!running) return false;
        Context ctx = getContext();
        if (ctx == null) return false;
        try {
            destroyRecognizer();
            recognizer = SpeechRecognizer.createSpeechRecognizer(ctx);
            recognizer.setRecognitionListener(recognitionListener);

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, currentLang);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, currentLang);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx.getPackageName());
            recognizer.startListening(intent);
            return true;
        } catch (Exception e) {
            destroyRecognizer();
            return false;
        }
    }

    private void scheduleRestart(long delayMs) {
        cancelPendingRestart();
        if (!running || !continuous) return;
        pendingRestart = () -> {
            pendingRestart = null;
            if (running && continuous) {
                startInternal();
            }
        };
        mainHandler.postDelayed(pendingRestart, delayMs);
    }

    private final RecognitionListener recognitionListener = new RecognitionListener() {
        @Override
        public void onReadyForSpeech(Bundle params) {
            consecutiveErrors = 0;
        }

        @Override
        public void onBeginningOfSpeech() {}

        @Override
        public void onRmsChanged(float rmsdB) {
            if (!running) return;
            float norm = Math.max(0f, Math.min(1f, (rmsdB + 2f) / 12f));
            JSObject obj = new JSObject();
            obj.put("rms", norm);
            notifyListeners("sttRms", obj);
        }

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {}

        @Override
        public void onPartialResults(Bundle partialResults) {
            if (!running || partialResults == null) return;
            ArrayList<String> list = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (list != null && !list.isEmpty() && list.get(0) != null) {
                String text = list.get(0).trim();
                if (!text.isEmpty()) {
                    JSObject obj = new JSObject();
                    obj.put("text", text);
                    notifyListeners("sttPartial", obj);
                }
            }
        }

        @Override
        public void onResults(Bundle results) {
            if (!running) return;
            consecutiveErrors = 0;
            String best = "";
            if (results != null) {
                ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (list != null && !list.isEmpty() && list.get(0) != null) {
                    best = list.get(0).trim();
                }
            }
            if (!best.isEmpty()) {
                JSObject obj = new JSObject();
                obj.put("text", best);
                notifyListeners("sttFinal", obj);
            }
            if (running && continuous) {
                scheduleRestart(200L);
            } else {
                running = false;
                destroyRecognizer();
                notifyListeners("sttEnd", new JSObject());
            }
        }

        @Override
        public void onError(int error) {
            if (!running) return;

            // Cisza lub brak dopasowania — normalne zjawisko między wypowiedziami.
            if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT || error == SpeechRecognizer.ERROR_CLIENT) {
                if (continuous && running) {
                    scheduleRestart(260L);
                } else {
                    running = false;
                    destroyRecognizer();
                    notifyListeners("sttEnd", new JSObject());
                }
                return;
            }

            if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                running = false;
                destroyRecognizer();
                JSObject err = new JSObject();
                err.put("code", error);
                err.put("message", "Brak zgody na mikrofon — włącz dostęp do mikrofonu dla aplikacji JARVIS.");
                notifyListeners("sttError", err);
                notifyListeners("sttEnd", new JSObject());
                return;
            }

            consecutiveErrors++;
            if (continuous && consecutiveErrors <= 5) {
                long backoff = Math.min(4000L, 350L * (1L << (consecutiveErrors - 1)));
                scheduleRestart(backoff);
                return;
            }

            running = false;
            destroyRecognizer();
            JSObject err = new JSObject();
            err.put("code", error);
            err.put(
                "message",
                error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT
                    ? "Rozpoznawanie mowy wymaga połączenia z internetem lub pobranego pakietu języka polskiego w telefonie."
                    : "Chwilowy problem z mikrofonem telefonu — dotknij ponownie mikrofonu."
            );
            notifyListeners("sttError", err);
            notifyListeners("sttEnd", new JSObject());
        }

        @Override
        public void onEvent(int eventType, Bundle params) {}
    };

    @Override
    protected void handleOnDestroy() {
        running = false;
        continuous = false;
        mainHandler.post(() -> {
            cancelPendingRestart();
            destroyRecognizer();
        });
        super.handleOnDestroy();
    }
}
