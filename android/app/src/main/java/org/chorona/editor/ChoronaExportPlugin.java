package org.chorona.editor;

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
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Native Android export bridge for Chorona (MIT).
 * Streams large media blobs in chunks to avoid WebView bridge size limits,
 * saves directly into Android MediaStore (Gallery / Music / Downloads) with zero
 * legacy storage permissions on Android 10+, and launches the native Android Share Sheet
 * via FileProvider.
 */
@CapacitorPlugin(name = "ChoronaExport")
public class ChoronaExportPlugin extends Plugin {

    private final ConcurrentHashMap<String, File> stagedFiles = new ConcurrentHashMap<>();

    private String sanitizeFilename(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "chorona_export.bin";
        }
        return raw.replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    @PluginMethod
    public void beginFile(PluginCall call) {
        try {
            String filename = sanitizeFilename(call.getString("filename", "chorona_export.bin"));
            File exportDir = new File(getContext().getCacheDir(), "chorona_exports");
            if (!exportDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                exportDir.mkdirs();
            }
            String token = UUID.randomUUID().toString();
            File staged = new File(exportDir, token.substring(0, 8) + "_" + filename);
            if (staged.exists()) {
                //noinspection ResultOfMethodCallIgnored
                staged.delete();
            }
            //noinspection ResultOfMethodCallIgnored
            staged.createNewFile();
            stagedFiles.put(token, staged);

            JSObject res = new JSObject();
            res.put("token", token);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to stage export file: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void appendChunk(PluginCall call) {
        String token = call.getString("token");
        String base64Chunk = call.getString("base64Chunk");
        if (token == null || base64Chunk == null) {
            call.reject("Missing token or base64Chunk.");
            return;
        }
        File staged = stagedFiles.get(token);
        if (staged == null) {
            call.reject("Invalid or expired export token.");
            return;
        }
        try {
            byte[] decoded = Base64.decode(base64Chunk, Base64.DEFAULT);
            try (FileOutputStream fos = new FileOutputStream(staged, true)) {
                fos.write(decoded);
            }
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to append export chunk: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void finishSave(PluginCall call) {
        String token = call.getString("token");
        String filename = sanitizeFilename(call.getString("filename", "chorona_export.mp4"));
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (token == null) {
            call.reject("Missing token.");
            return;
        }
        File staged = stagedFiles.remove(token);
        if (staged == null || !staged.exists()) {
            call.reject("Staged export file not found.");
            return;
        }

        try {
            Context context = getContext();
            String savedLocation;
            String savedUriStr;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                Uri collection;
                String relativePath;
                if (mimeType != null && mimeType.startsWith("video/")) {
                    collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                    relativePath = Environment.DIRECTORY_MOVIES + "/Chorona";
                } else if (mimeType != null && mimeType.startsWith("image/")) {
                    collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    relativePath = Environment.DIRECTORY_PICTURES + "/Chorona";
                } else if (mimeType != null && mimeType.startsWith("audio/")) {
                    collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                    relativePath = Environment.DIRECTORY_MUSIC + "/Chorona";
                } else {
                    collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    relativePath = Environment.DIRECTORY_DOWNLOADS + "/Chorona";
                }

                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                ContentResolver resolver = context.getContentResolver();
                Uri itemUri = resolver.insert(collection, values);
                if (itemUri == null) {
                    throw new IllegalStateException("MediaStore returned null URI.");
                }

                try (
                    InputStream in = new FileInputStream(staged);
                    OutputStream out = resolver.openOutputStream(itemUri)
                ) {
                    if (out == null) {
                        throw new IllegalStateException("Could not open MediaStore output stream.");
                    }
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                    }
                    out.flush();
                }

                ContentValues doneValues = new ContentValues();
                doneValues.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(itemUri, doneValues, null, null);

                savedLocation = relativePath + "/" + filename;
                savedUriStr = itemUri.toString();
            } else {
                File dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = context.getFilesDir();
                File dest = new File(dir, filename);
                try (
                    InputStream in = new FileInputStream(staged);
                    OutputStream out = new FileOutputStream(dest)
                ) {
                    byte[] buf = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                    }
                }
                savedLocation = dest.getAbsolutePath();
                savedUriStr = Uri.fromFile(dest).toString();
            }

            // Clean up staged cache file after saving to MediaStore
            //noinspection ResultOfMethodCallIgnored
            staged.delete();

            JSObject res = new JSObject();
            res.put("saved", true);
            res.put("location", savedLocation);
            res.put("uri", savedUriStr);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to save file to device: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void finishShare(PluginCall call) {
        String token = call.getString("token");
        String filename = sanitizeFilename(call.getString("filename", "chorona_export.mp4"));
        String mimeType = call.getString("mimeType", "*/*");
        String title = call.getString("title", "Share Chorona Export");
        if (token == null) {
            call.reject("Missing token.");
            return;
        }
        File staged = stagedFiles.remove(token);
        if (staged == null || !staged.exists()) {
            call.reject("Staged export file not found.");
            return;
        }

        try {
            Context context = getContext();
            // Rename staged file cleanly so receiving apps see the real filename
            File shareFile = new File(staged.getParentFile(), filename);
            if (shareFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                shareFile.delete();
            }
            if (!staged.renameTo(shareFile)) {
                shareFile = staged;
            }

            Uri contentUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                shareFile
            );

            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType != null && !mimeType.isEmpty() ? mimeType : "*/*");
            shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            shareIntent.putExtra(Intent.EXTRA_SUBJECT, title);
            shareIntent.setClipData(ClipData.newRawUri(title, contentUri));
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            getActivity().runOnUiThread(() -> getActivity().startActivity(chooser));

            JSObject res = new JSObject();
            res.put("shared", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Failed to launch Android Share Sheet: " + e.getMessage(), e);
        }
    }
}
