package com.rockbite.mobile.notifications;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Get Them Out notification helpers. On Android the FCM token comes from @capacitor/push-notifications;
 * this plugin reports whether the default Firebase app is configured and opens notification settings.
 */
@CapacitorPlugin(name = "RockbiteNotifications")
public class RockbiteNotificationsPlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("firebaseConfigured", firebaseConfigured());
        call.resolve(result);
    }

    /** Android reads Firebase options from the app's compiled resources. */
    @PluginMethod
    public void configureFirebase(PluginCall call) {
        status(call);
    }

    @PluginMethod
    public void fcmToken(PluginCall call) {
        call.unavailable("Android delivers the FCM token through PushNotifications 'registration'.");
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Context context = getContext();
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.getPackageName()));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Notification settings are unavailable", error);
        }
    }

    @SuppressLint("DiscouragedApi")
    private boolean firebaseConfigured() {
        Context context = getContext();
        return context.getResources().getIdentifier("google_app_id", "string", context.getPackageName()) != 0;
    }
}
