package net.serwer256.jarvis;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.util.ArrayList;

/**
 * Nasłuch słowa-klucza "Jarvis" w tle (foreground service + SpeechRecognizer).
 * Po wykryciu uruchamia aplikację przez deep-link jarvis://wake.
 * Podczas aktywnej Rozmowy na żywo pauzuje SpeechRecognizer (ACTION_PAUSE_FOR_LIVE),
 * aby zwolnić mikrofon dla WebView/Gemini Live bez wyłączania usługi w tle.
 */
public class WakeWordService extends Service {

    public static final String ACTION_PAUSE_FOR_LIVE = "net.serwer256.jarvis.WAKE_PAUSE_FOR_LIVE";
    public static final String ACTION_RESUME_AFTER_LIVE = "net.serwer256.jarvis.WAKE_RESUME_AFTER_LIVE";

    public static volatile boolean isRunning = false;
    public static volatile boolean pausedForLive = false;

    private static final String CHANNEL = "jarvis_wake";
    private SpeechRecognizer recognizer;
    private Intent recognizerIntent;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean running = false;
    private boolean triggered = false;
    private int consecutiveErrors = 0;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_PAUSE_FOR_LIVE.equals(action)) {
            if (!running) {
                pausedForLive = false;
                stopSelf();
                return START_NOT_STICKY;
            }
            pausedForLive = true;
            pauseRecognitionForLive();
            updateNotification("JARVIS — rozmowa na żywo aktywna", "Nasłuch w tle wznowi się automatycznie po zakończeniu.");
            return START_STICKY;
        }
        if (ACTION_RESUME_AFTER_LIVE.equals(action)) {
            pausedForLive = false;
            triggered = false;
            if (!running) {
                stopSelf();
                return START_NOT_STICKY;
            }
            consecutiveErrors = 0;
            updateNotification("JARVIS nasłuchuje", "Powiedz \"Szef\" (agent) lub \"Jarvis\", aby uruchomić.");
            startListening();
            return START_STICKY;
        }
        if (!running) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                isRunning = false;
                stopSelf();
                return START_NOT_STICKY;
            }
            running = true;
            isRunning = true;
            triggered = false;
            consecutiveErrors = 0;
            if (!startForegroundNotif()) {
                running = false;
                isRunning = false;
                stopSelf();
                return START_NOT_STICKY;
            }
            if (!pausedForLive) {
                startListening();
            }
        }
        return START_STICKY;
    }

    private Notification buildNotification(String title, String text) {
        return new NotificationCompat.Builder(this, CHANNEL)
                .setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private void updateNotification(String title, String text) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(1, buildNotification(title, text));
            }
        } catch (Exception ignored) {
        }
    }

    private void pauseRecognitionForLive() {
        triggered = false;
        handler.removeCallbacksAndMessages(null);
        handler.post(() -> {
            try {
                if (recognizer != null) {
                    recognizer.cancel();
                    recognizer.destroy();
                    recognizer = null;
                }
            } catch (Exception ignored) {
            }
        });
    }

    private boolean startForegroundNotif() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "JARVIS nasłuch", NotificationManager.IMPORTANCE_LOW);
            if (nm != null) nm.createNotificationChannel(ch);
        }
        Notification n = buildNotification("JARVIS nasłuchuje", "Powiedz \"Szef\" (agent) lub \"Jarvis\", aby uruchomić.");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(1, n);
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void startListening() {
        handler.post(() -> {
            if (!running || pausedForLive) return;
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                    running = false;
                    stopSelf();
                    return;
                }
                if (recognizer == null) {
                    recognizer = SpeechRecognizer.createSpeechRecognizer(this);
                    recognizerIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    recognizerIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    recognizerIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "pl-PL");
                    recognizerIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                    recognizer.setRecognitionListener(listener);
                }
                recognizer.startListening(recognizerIntent);
            } catch (Exception e) {
                restart(1500);
            }
        });
    }

    private void restart(long delayMs) {
        if (!running || pausedForLive) return;
        handler.postDelayed(() -> {
            if (running && !pausedForLive) {
                try {
                    if (recognizer != null) recognizer.cancel();
                } catch (Exception ignored) {
                }
                startListening();
            }
        }, delayMs);
    }

    private final RecognitionListener listener = new RecognitionListener() {
        @Override
        public void onResults(Bundle results) {
            if (!running || pausedForLive) return;
            consecutiveErrors = 0;
            handle(results);
            restart(500);
        }
        @Override
        public void onPartialResults(Bundle partialResults) {
            if (!running || pausedForLive) return;
            handle(partialResults);
        }
        @Override
        public void onError(int error) {
            if (!running || pausedForLive) return;
            // Brak uprawnień do mikrofonu: nie marnuj baterii w pętli błędów.
            if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                running = false;
                stopSelf();
                return;
            }
            consecutiveErrors = Math.min(consecutiveErrors + 1, 5);
            long delay = Math.min(15000L, 900L * (1L << (consecutiveErrors - 1)));
            restart(delay);
        }
        @Override public void onReadyForSpeech(Bundle params) { consecutiveErrors = 0; }
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rmsdB) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onEvent(int eventType, Bundle params) {}
    };

    private void handle(Bundle b) {
        ArrayList<String> list = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list == null) return;
        for (String s : list) {
            if (s == null) continue;
            String t = s.toLowerCase();
            // „szef" → otwórz Tryb Szefa (centralny agent); „jarvis" → zwykły nasłuch.
            if (t.contains("szef")) {
                if (!triggered) {
                    triggered = true;
                    launchApp("jarvis://boss");
                    handler.postDelayed(() -> triggered = false, 4000);
                }
                return;
            }
            if (t.contains("jarvis")) {
                if (!triggered) {
                    triggered = true;
                    launchApp("jarvis://wake");
                    handler.postDelayed(() -> triggered = false, 4000);
                }
                return;
            }
        }
    }

    private void launchApp(String uri) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
            i.setPackage(getPackageName());
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onDestroy() {
        running = false;
        isRunning = false;
        pausedForLive = false;
        handler.removeCallbacksAndMessages(null);
        try {
            if (recognizer != null) {
                recognizer.destroy();
                recognizer = null;
            }
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }
}
