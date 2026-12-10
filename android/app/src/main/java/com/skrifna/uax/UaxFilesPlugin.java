package com.skrifna.uax;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

@CapacitorPlugin(name = "UaxFiles")
public class UaxFilesPlugin extends Plugin {
    private static final int MAX_INLINE_BASE64_BYTES = 12 * 1024 * 1024;

    private static String sanitizeFileName(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "archivo_uax";
        }
        String base = new File(raw.trim()).getName();
        String safe = base.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.isEmpty() || ".".equals(safe) || "..".equals(safe)) {
            return "archivo_uax";
        }
        return safe.length() > 150 ? safe.substring(0, 150) : safe;
    }

    private static String resolveMimeType(String filename, String explicitMime) {
        if (explicitMime != null && !explicitMime.trim().isEmpty() && !"application/octet-stream".equalsIgnoreCase(explicitMime.trim())) {
            return explicitMime.trim();
        }
        String safe = sanitizeFileName(filename).toLowerCase(Locale.US);
        int dot = safe.lastIndexOf('.');
        if (dot >= 0 && dot < safe.length() - 1) {
            String ext = safe.substring(dot + 1);
            String guessed = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if (guessed != null && !guessed.isEmpty()) {
                return guessed;
            }
        }
        return "*/*";
    }

    private static File getDownloadDir(Context ctx) {
        File dir = new File(ctx.getFilesDir(), "uax_downloads");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static void saveCopyToDownloadsMediaStore(Context ctx, String filename, String mimeType, byte[] bytes) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return;
        }
        try {
            ContentResolver resolver = ctx.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
            values.put(MediaStore.Downloads.MIME_TYPE, "*/*".equals(mimeType) ? "application/octet-stream" : mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/UAX");
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return;

            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out != null) {
                    out.write(bytes);
                    out.flush();
                }
            }

            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
        } catch (Exception ignored) {
            // Copia pública opcional: el archivo principal ya quedó guardado en filesDir/uax_downloads
        }
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String base64 = call.getString("base64");
        String rawName = call.getString("filename", "archivo_uax");
        String rawMime = call.getString("mimeType", "");

        if (base64 == null || base64.isEmpty()) {
            call.reject("Falta contenido base64 del archivo");
            return;
        }

        try {
            int commaIdx = base64.indexOf(',');
            String cleanB64 = commaIdx >= 0 ? base64.substring(commaIdx + 1) : base64;
            byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);

            Context ctx = getContext();
            String safeName = sanitizeFileName(rawName);
            String mimeType = resolveMimeType(safeName, rawMime);

            File dest = new File(getDownloadDir(ctx), safeName);
            try (FileOutputStream fos = new FileOutputStream(dest, false)) {
                fos.write(bytes);
                fos.flush();
            }

            saveCopyToDownloadsMediaStore(ctx, safeName, mimeType, bytes);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("filename", safeName);
            ret.put("sizeBytes", bytes.length);
            ret.put("mimeType", mimeType);
            ret.put("localPath", dest.getAbsolutePath());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No se pudo guardar el archivo en el dispositivo", e);
        }
    }

    @PluginMethod
    public void hasLocalFile(PluginCall call) {
        String rawName = call.getString("filename", "");
        boolean includeBase64 = Boolean.TRUE.equals(call.getBoolean("includeBase64", false));

        if (rawName == null || rawName.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("exists", false);
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();
        String safeName = sanitizeFileName(rawName);
        File file = new File(getDownloadDir(ctx), safeName);
        boolean exists = file.exists() && file.isFile() && file.length() > 0;

        JSObject ret = new JSObject();
        ret.put("exists", exists);
        ret.put("filename", safeName);
        if (exists) {
            ret.put("sizeBytes", file.length());
            ret.put("mimeType", resolveMimeType(safeName, null));
            if (includeBase64 && file.length() <= MAX_INLINE_BASE64_BYTES) {
                try (FileInputStream fis = new FileInputStream(file)) {
                    byte[] data = new byte[(int) file.length()];
                    int offset = 0;
                    int read;
                    while (offset < data.length && (read = fis.read(data, offset, data.length - offset)) != -1) {
                        offset += read;
                    }
                    ret.put("base64", Base64.encodeToString(data, Base64.NO_WRAP));
                } catch (Exception ignored) {
                    // Omitir base64 si falla lectura inline
                }
            }
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        String safeName = sanitizeFileName(call.getString("filename", ""));
        String mimeType = resolveMimeType(safeName, call.getString("mimeType", ""));

        Context ctx = getContext();
        File file = new File(getDownloadDir(ctx), safeName);
        if (!file.exists()) {
            call.reject("El archivo aún no está descargado en el dispositivo.");
            return;
        }

        try {
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(uri, mimeType);
            viewIntent.setClipData(ClipData.newRawUri(safeName, uri));
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            try {
                ctx.startActivity(viewIntent);
            } catch (ActivityNotFoundException err) {
                Intent chooser = Intent.createChooser(viewIntent, "Abrir con...");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(chooser);
            }

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No hay una aplicación compatible para abrir este archivo o falló la apertura.", e);
        }
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String safeName = sanitizeFileName(call.getString("filename", ""));
        String mimeType = resolveMimeType(safeName, call.getString("mimeType", ""));
        String title = call.getString("title", safeName);

        Context ctx = getContext();
        File file = new File(getDownloadDir(ctx), safeName);
        if (!file.exists()) {
            call.reject("Descarga primero el archivo para poder compartirlo.");
            return;
        }

        try {
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType);
            shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
            shareIntent.putExtra(Intent.EXTRA_SUBJECT, title);
            shareIntent.setClipData(ClipData.newRawUri(title, uri));
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, "Compartir archivo");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            ctx.startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("shared", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No se pudo abrir el menú de compartir.", e);
        }
    }
}
