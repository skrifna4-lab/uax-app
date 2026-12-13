package com.skrifna.uax;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONArray;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Queue;

/**
 * Servicio FCM nativo para UAX:
 * 1) Reenvía el evento al plugin de Capacitor cuando la app está abierta.
 * 2) Muestra notificación local de alta prioridad con la app cerrada o en segundo plano.
 * 3) Reproduce automáticamente en cola FIFO (MediaPlayer USAGE_ALARM + WakeLock acotado)
 *    el audio remoto recibido en `audioUrl` / `audioUrls`.
 */
public class UaxMessagingService extends MessagingService {

    private static final String TAG = "UaxFCM";
    private static final String CHANNEL_ID = "uax_task_alerts";
    private static final long MAX_CLIP_WAKELOCK_MS = 45_000L;

    private static final Object AUDIO_LOCK = new Object();
    private static final Queue<String> AUDIO_QUEUE = new ArrayDeque<>();
    private static boolean isPlayingQueue = false;
    private static MediaPlayer activePlayer = null;
    private static PowerManager.WakeLock activeWakeLock = null;

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        try {
            super.onMessageReceived(remoteMessage);
        } catch (Throwable t) {
            Log.w(TAG, "Capacitor MessagingService super falló: " + t.getMessage());
        }

        Map<String, String> data = remoteMessage.getData();
        String title = data != null ? data.get("title") : null;
        String body = data != null ? data.get("body") : null;
        String route = data != null ? data.get("route") : null;

        if ((title == null || title.isEmpty()) && remoteMessage.getNotification() != null) {
            title = remoteMessage.getNotification().getTitle();
        }
        if ((body == null || body.isEmpty()) && remoteMessage.getNotification() != null) {
            body = remoteMessage.getNotification().getBody();
        }

        if (title == null || title.isEmpty()) {
            title = "UAX · Aviso Académico";
        }
        if (body == null || body.isEmpty()) {
            body = "Tienes una actualización pendiente en tu Aula Virtual.";
        }

        showNativeNotification(title, body, route);

        SharedPreferences prefs = getApplicationContext().getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
        String voicePushPref = prefs.getString("uax_voice_push_enabled", "true");
        String serverVoiceFlag = data != null ? data.get("voiceEnabled") : null;
        boolean allowVoice = !"false".equalsIgnoreCase(voicePushPref) && !"false".equalsIgnoreCase(serverVoiceFlag);

        List<String> urls = allowVoice ? extractAudioUrls(data) : new ArrayList<>();
        if (!urls.isEmpty()) {
            enqueueAndPlayUrls(getApplicationContext(), urls);
        }
    }

    private List<String> extractAudioUrls(Map<String, String> data) {
        List<String> urls = new ArrayList<>();
        if (data == null) return urls;

        String primary = data.get("audioUrl");
        if (primary != null) {
            String trimmed = primary.trim();
            if (!trimmed.isEmpty() && (trimmed.startsWith("https://") || trimmed.startsWith("http://"))) {
                urls.add(trimmed);
                return urls;
            }
        }

        String rawArray = data.get("audioUrls");
        if (rawArray != null && !rawArray.trim().isEmpty()) {
            try {
                JSONArray arr = new JSONArray(rawArray);
                for (int i = 0; i < arr.length(); i++) {
                    String item = arr.optString(i, "").trim();
                    if (!item.isEmpty() && (item.startsWith("https://") || item.startsWith("http://"))) {
                        urls.add(item);
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "audioUrls JSON inválido: " + e.getMessage());
            }
        }
        return urls;
    }

    private void showNativeNotification(String title, String body, String route) {
        try {
            NotificationManager manager =
                    (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID,
                        "Avisos y Tareas UAX",
                        NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Notificaciones automáticas de tareas y clases con aviso de voz");
                channel.enableVibration(true);
                manager.createNotificationChannel(channel);
            }

            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (route != null && !route.trim().isEmpty()) {
                intent.putExtra("uax_route", route.trim());
            }

            int reqCode = (int) (System.currentTimeMillis() & 0x7fffffff);
            PendingIntent pendingIntent = PendingIntent.getActivity(
                    this,
                    reqCode,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            int iconId = getResources().getIdentifier("ic_launcher", "mipmap", getPackageName());
            if (iconId == 0) {
                iconId = android.R.drawable.ic_dialog_info;
            }

            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(iconId)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                    .setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setDefaults(NotificationCompat.DEFAULT_VIBRATE | NotificationCompat.DEFAULT_LIGHTS)
                    .setContentIntent(pendingIntent);

            manager.notify(reqCode, builder.build());
        } catch (Throwable t) {
            Log.e(TAG, "Error mostrando notificación local: " + t.getMessage());
        }
    }

    private static void enqueueAndPlayUrls(Context appCtx, List<String> urls) {
        synchronized (AUDIO_LOCK) {
            for (String u : urls) {
                if (AUDIO_QUEUE.size() < 12) {
                    AUDIO_QUEUE.offer(u);
                }
            }
            if (!isPlayingQueue) {
                isPlayingQueue = true;
                playNextLocked(appCtx);
            }
        }
    }

    private static void playNextLocked(Context appCtx) {
        String nextUrl = AUDIO_QUEUE.poll();
        if (nextUrl == null) {
            isPlayingQueue = false;
            releaseResourcesLocked();
            return;
        }

        releasePlayerLocked();
        acquireWakeLockLocked(appCtx);

        try {
            MediaPlayer player = new MediaPlayer();
            activePlayer = player;
            player.setAudioAttributes(
                    new AudioAttributes.Builder()
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .build()
            );
            player.setDataSource(nextUrl);
            player.setOnPreparedListener(MediaPlayer::start);
            player.setOnCompletionListener(mp -> {
                synchronized (AUDIO_LOCK) {
                    playNextLocked(appCtx);
                }
            });
            player.setOnErrorListener((mp, what, extra) -> {
                Log.w(TAG, "MediaPlayer error what=" + what + " extra=" + extra + " url=" + nextUrl);
                synchronized (AUDIO_LOCK) {
                    playNextLocked(appCtx);
                }
                return true;
            });
            player.prepareAsync();
        } catch (Throwable t) {
            Log.e(TAG, "Error iniciando reproducción de audio FCM: " + t.getMessage());
            playNextLocked(appCtx);
        }
    }

    private static void releasePlayerLocked() {
        if (activePlayer != null) {
            try {
                activePlayer.reset();
            } catch (Throwable ignored) {}
            try {
                activePlayer.release();
            } catch (Throwable ignored) {}
            activePlayer = null;
        }
    }

    private static void acquireWakeLockLocked(Context appCtx) {
        try {
            if (activeWakeLock == null) {
                PowerManager pm = (PowerManager) appCtx.getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    activeWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "uax:fcm_audio");
                    activeWakeLock.setReferenceCounted(false);
                }
            }
            if (activeWakeLock != null && !activeWakeLock.isHeld()) {
                activeWakeLock.acquire(MAX_CLIP_WAKELOCK_MS);
            }
        } catch (Throwable ignored) {}
    }

    private static void releaseResourcesLocked() {
        releasePlayerLocked();
        if (activeWakeLock != null) {
            try {
                if (activeWakeLock.isHeld()) {
                    activeWakeLock.release();
                }
            } catch (Throwable ignored) {}
            activeWakeLock = null;
        }
    }
}
