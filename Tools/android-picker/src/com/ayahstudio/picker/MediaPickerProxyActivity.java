// Native Android picker proxy for AyahStudio (compiled into
// Assets/AyahStudio/Plugins/Android/AyahMediaPicker.aar by Tools/android-picker/build-aar.sh).
//
// Unity 6 provides no way to receive startActivityForResult results from C#
// (com.unity3d.player.UnityPlayer has no result callback), so this transparent
// Activity owns the SAF document picker, streams the chosen content:// URI into
// the app's cache (the same app uid needs no permissions) and reports the local
// path back to the C# bridge through UnitySendMessage.
//
// Rebuild (from this directory): sh build-aar.sh

package com.ayahstudio.picker;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;

import com.unity3d.player.UnityPlayer;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

public class MediaPickerProxyActivity extends Activity {

    private static final int REQUEST_PICK = 0x5AD10;

    private String bridgeName;

    @Override
    protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        bridgeName = getIntent().getStringExtra("bridge");
        if (savedState != null) { // recreated after process death: the picker session is gone
            report("CANCEL");
            finish();
            return;
        }

        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        pick.addCategory(Intent.CATEGORY_OPENABLE);
        pick.setType("*/*");
        String csv = getIntent().getStringExtra("mimes");
        if (csv != null && !csv.isEmpty()) pick.putExtra(Intent.EXTRA_MIME_TYPES, csv.split(","));

        try {
            startActivityForResult(pick, REQUEST_PICK);
        } catch (Exception error) {
            report("ERR|The system file picker could not be opened: " + message(error));
            finish();
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != REQUEST_PICK) {
            finish();
            return;
        }
        if (result != RESULT_OK || data == null || data.getData() == null) {
            report(result == RESULT_OK ? "ERR|No file was returned by the picker." : "CANCEL");
            finish();
            return;
        }

        Uri uri = data.getData();
        try {
            String name = displayName(uri);
            if (name == null || name.trim().isEmpty()) {
                String segment = uri.getLastPathSegment();
                name = segment == null || segment.trim().isEmpty() ? "media.dat" : segment;
            }
            name = sanitize(name);

            File directory = new File(getCacheDir(), "ayah_import/" + System.currentTimeMillis());
            if (!directory.mkdirs()) throw new IllegalStateException("The import cache could not be created.");
            File destination = new File(directory, name);
            copy(uri, destination);
            report("OK|" + name + "|" + destination.getAbsolutePath());
        } catch (Exception error) {
            report("ERR|The selected file could not be copied: " + message(error));
        }
        finish();
    }

    private void copy(Uri uri, File destination) throws Exception {
        InputStream input = getContentResolver().openInputStream(uri);
        if (input == null) throw new IllegalStateException("The content stream was unavailable.");
        OutputStream output = new FileOutputStream(destination);
        try {
            byte[] buffer = new byte[16 * 1024];
            int read;
            while ((read = input.read(buffer)) > 0) output.write(buffer, 0, read);
            output.flush();
        } finally {
            input.close();
            output.close();
        }
    }

    private String displayName(Uri uri) {
        Cursor cursor = null;
        try {
            cursor = getContentResolver().query(
                    uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (column >= 0) return cursor.getString(column);
            }
        } catch (Exception ignored) {
            // fall back to the URI segment - DISPLAY_NAME is not offered by every provider
        } finally {
            if (cursor != null) cursor.close();
        }
        return null;
    }

    private static String sanitize(String name) {
        String cleaned = name.replaceAll("[/\\\\:*?\"<>|\\n\\r\\t]", "_").replaceAll("\\.\\.+", "_");
        if (cleaned.isEmpty() || ".".equals(cleaned) || "..".equals(cleaned)) cleaned = "media.dat";
        // Trim from the front so the extension - which drives kind detection - survives.
        if (cleaned.length() > 128) cleaned = cleaned.substring(cleaned.length() - 128);
        return cleaned;
    }

    private void report(String payload) {
        if (bridgeName == null || bridgeName.isEmpty()) return;
        UnityPlayer.UnitySendMessage(bridgeName, "HandleNativePick", payload);
    }

    private static String message(Exception error) {
        String text = error.getMessage();
        if (text == null || text.isEmpty()) text = error.getClass().getSimpleName();
        return text.replace('|', ' ').replace('\n', ' ');
    }
}
