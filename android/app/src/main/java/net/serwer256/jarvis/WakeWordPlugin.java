package net.serwer256.jarvis;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Most JS → natywny nasłuch słowa-klucza w tle. */
@CapacitorPlugin(name = "WakeWord")
public class WakeWordPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            call.reject("Brak uprawnienia RECORD_AUDIO — nie można uruchomić usługi nasłuchu w tle.");
            return;
        }
        try {
            Intent i = new Intent(getContext(), WakeWordService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(i);
            } else {
                getContext().startService(i);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Nie udało się uruchomić WakeWordService: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), WakeWordService.class));
        call.resolve();
    }

    @PluginMethod
    public void pauseForLive(PluginCall call) {
        if (WakeWordService.isRunning) {
            try {
                Intent i = new Intent(getContext(), WakeWordService.class);
                i.setAction(WakeWordService.ACTION_PAUSE_FOR_LIVE);
                getContext().startService(i);
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void resumeAfterLive(PluginCall call) {
        if (WakeWordService.isRunning) {
            try {
                Intent i = new Intent(getContext(), WakeWordService.class);
                i.setAction(WakeWordService.ACTION_RESUME_AFTER_LIVE);
                getContext().startService(i);
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }
}
