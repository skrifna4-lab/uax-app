package com.skrifna.uax;

import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;

/**
 * Plugin puente seguro para comprobar si Firebase (google-services.json) está
 * inicializado y obtener el token FCM sin lanzar RuntimeException en Capacitor.
 */
@CapacitorPlugin(name = "UaxFirebase")
public class UaxFirebasePlugin extends Plugin {

    private boolean ensureFirebaseInitialized(Context ctx) {
        if (ctx == null) return false;
        try {
            if (!FirebaseApp.getApps(ctx).isEmpty()) {
                return true;
            }
            FirebaseOptions opts = FirebaseOptions.fromResource(ctx);
            if (opts == null || opts.getApplicationId() == null || opts.getApplicationId().trim().isEmpty()) {
                return false;
            }
            FirebaseApp app = FirebaseApp.initializeApp(ctx);
            return app != null;
        } catch (Throwable t) {
            return false;
        }
    }

    @PluginMethod
    public void isConfigured(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            boolean configured = ensureFirebaseInitialized(getContext());
            ret.put("configured", configured);
            if (configured) {
                try {
                    String projectId = FirebaseApp.getInstance().getOptions().getProjectId();
                    ret.put("projectId", projectId);
                } catch (Throwable ignored) {}
            } else {
                ret.put("reason", "missing_google_services");
            }
        } catch (Throwable t) {
            ret.put("configured", false);
            ret.put("reason", "missing_google_services");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getTokenSafe(PluginCall call) {
        try {
            if (!ensureFirebaseInitialized(getContext())) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("configured", false);
                ret.put("reason", "missing_google_services");
                call.resolve(ret);
                return;
            }

            FirebaseMessaging messaging = FirebaseMessaging.getInstance();
            messaging.setAutoInitEnabled(true);
            messaging.getToken().addOnCompleteListener((task) -> {
                JSObject ret = new JSObject();
                ret.put("configured", true);
                try {
                    if (task.isSuccessful() && task.getResult() != null && !task.getResult().isEmpty()) {
                        ret.put("ok", true);
                        ret.put("token", task.getResult());
                    } else {
                        ret.put("ok", false);
                        Exception ex = task.getException();
                        ret.put("reason", ex != null && ex.getLocalizedMessage() != null
                                ? ex.getLocalizedMessage()
                                : "fcm_token_unavailable");
                    }
                } catch (Throwable t) {
                    ret.put("ok", false);
                    ret.put("reason", t.getMessage() != null ? t.getMessage() : "fcm_token_error");
                }
                call.resolve(ret);
            });
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("configured", false);
            ret.put("reason", t.getMessage() != null ? t.getMessage() : "firebase_init_error");
            call.resolve(ret);
        }
    }
}
