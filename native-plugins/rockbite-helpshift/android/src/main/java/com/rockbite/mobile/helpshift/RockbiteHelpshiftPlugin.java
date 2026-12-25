package com.rockbite.mobile.helpshift;

import android.app.Application;
import android.util.Log;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.helpshift.*;
import java.util.*;
import org.json.JSONObject;

@CapacitorPlugin(name = "RockbiteHelpshift")
public final class RockbiteHelpshiftPlugin extends Plugin implements HelpshiftEventsListener {
    private static boolean installed;

    public static void install(Application app) {
        PluginConfig config = CapConfig.loadDefault(app).getPluginConfiguration("RockbiteHelpshift");
        String platform = config.getString("androidPlatformId"), domain = config.getString("domain");
        if (platform == null || domain == null) return;
        try {
            Helpshift.install(app, platform, domain, new HashMap<>());
            installed = true;
        } catch (UnsupportedOSVersionException | HelpshiftInstallException error) {
            Log.w("RockbiteHelpshift", "Installation failed. Using email support.");
        }
    }

    @Override public void load() {
        if (installed) Helpshift.setHelpshiftEventsListener(this);
    }

    @PluginMethod public void login(PluginCall call) {
        Map<String, String> user = new HashMap<>();
        user.put("userId", call.getString("userId"));
        user.put("appVersion", call.getString("appVersion"));
        if (installed && Helpshift.login(user)) call.resolve();
        else call.unavailable();
    }

    @PluginMethod public void logout(PluginCall call) {
        if (installed) Helpshift.logout();
        call.resolve();
    }

    @PluginMethod public void setLanguage(PluginCall call) {
        if (installed) Helpshift.setLanguage(call.getString("language"));
        call.resolve();
    }

    @PluginMethod public void requestUnreadCount(PluginCall call) {
        if (installed) Helpshift.requestUnreadMessageCount(true);
        call.resolve();
    }

    // Capacitor passes nested JSON objects. SDK X expects Java maps for metadata and each CIF.
    private static Map<String, Object> fields(JSONObject source) {
        Map<String, Object> result = new HashMap<>();
        for (Iterator<String> keys = source.keys(); keys.hasNext();) {
            String key = keys.next();
            Object value = source.opt(key);
            result.put(key, value instanceof JSONObject nested ? fields(nested) : value);
        }
        return result;
    }

    @PluginMethod public void open(PluginCall call) {
        if (!installed || getActivity() == null) { call.unavailable(); return; }
        Map<String, Object> config = fields(call.getObject("config"));
        if (config.get("tags") instanceof org.json.JSONArray tags) {
            String[] values = new String[tags.length()];
            for (int i = 0; i < tags.length(); i++) values[i] = tags.optString(i);
            config.put("tags", values);
        }
        getActivity().runOnUiThread(() -> {
            switch (call.getString("destination", "")) {
                case "chat" -> Helpshift.showConversation(getActivity(), config);
                case "article" -> Helpshift.showSingleFAQ(getActivity(), call.getString("faqId"), config);
                default -> Helpshift.showFAQs(getActivity(), config);
            }
            call.resolve();
        });
    }

    @Override public void onEventOccurred(String name, Map<String, Object> data) {
        if (HelpshiftEvent.RECEIVED_UNREAD_MESSAGE_COUNT.equals(name)) {
            JSObject event = new JSObject();
            event.put("count", data.get(HelpshiftEvent.DATA_MESSAGE_COUNT));
            notifyListeners("unread", event);
        } else if (HelpshiftEvent.SDK_SESSION_ENDED.equals(name)) {
            Helpshift.requestUnreadMessageCount(true);
        }
    }

    @Override public void onUserAuthenticationFailure(HelpshiftAuthenticationFailureReason reason) {
        notifyListeners("authenticationFailed", new JSObject());
    }
}
