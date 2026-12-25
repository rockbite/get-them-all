package com.rockbite.mobile.playeridentity;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.GamesSignInClient;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.PlayGamesSdk;

/**
 * Play Games Services v2 identity for the Hobbyworld account backend. This is not Google web sign-in and not Play
 * Billing: the device returns a one-time server auth code from requestServerSideAccess(); the backend exchanges it
 * with its own OAuth credentials and asks Play Games which player of our application it belongs to. Without a
 * configured Play Games project id and server client id the provider reports unavailable and the SDK is never touched.
 */
@CapacitorPlugin(name = "RockbitePlayerIdentity")
public class RockbitePlayerIdentityPlugin extends Plugin {
    private volatile boolean initialized;
    private boolean signInInProgress;

    private String resource(String name) {
        int id = getContext().getResources().getIdentifier(name, "string", getContext().getPackageName());
        return id == 0 ? "" : getContext().getString(id).trim();
    }

    private boolean configured() {
        return !resource("game_services_project_id").isEmpty() && !resource("game_services_server_client_id").isEmpty();
    }

    private static String deviceModel() {
        String model = Build.MODEL == null ? "Android" : Build.MODEL;
        return model.length() > 40 ? model.substring(0, 40) : model;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("provider", "play_games");
        result.put("deviceModel", deviceModel());
        Activity activity = getActivity();
        if (!configured() || activity == null) {
            result.put("available", false);
            result.put("authenticated", false);
            result.put("reason", "not_configured");
            call.resolve(result);
            return;
        }
        if (!initialized) {
            result.put("available", true);
            result.put("authenticated", false);
            result.put("reason", "not_signed_in");
            call.resolve(result);
            return;
        }
        PlayGames.getGamesSignInClient(activity).isAuthenticated().addOnCompleteListener(task -> {
            boolean authenticated = task.isSuccessful() && task.getResult().isAuthenticated();
            result.put("available", true);
            result.put("authenticated", authenticated);
            result.put("reason", authenticated ? "" : "not_signed_in");
            call.resolve(result);
        });
    }

    /** Only an explicit interactive request may start Play Games or show its sign-in UI. */
    @PluginMethod
    public void proof(PluginCall call) {
        Activity activity = getActivity();
        if (!configured() || activity == null) {
            call.reject("Play Games is not configured for this build.", "UNAVAILABLE");
            return;
        }
        if (Boolean.TRUE.equals(call.getBoolean("interactive", false))) {
            activity.runOnUiThread(() -> startSignIn(activity, call));
            return;
        }
        if (!initialized) {
            call.reject("Play Games sign-in needed.", "NOT_SIGNED_IN");
            return;
        }
        GamesSignInClient client = PlayGames.getGamesSignInClient(activity);
        client.isAuthenticated().addOnCompleteListener(state -> {
            boolean authenticated = state.isSuccessful() && state.getResult().isAuthenticated();
            if (authenticated) {
                requestCode(client, call);
                return;
            }
            call.reject("Play Games sign-in needed.", "NOT_SIGNED_IN");
        });
    }

    private void startSignIn(Activity activity, PluginCall call) {
        if (signInInProgress) {
            call.reject("Play Games sign-in is already in progress.", "UNAVAILABLE");
            return;
        }
        signInInProgress = true;
        try {
            if (!initialized) {
                PlayGamesSdk.initialize(getContext());
                initialized = true;
            }
            Intent intent = new Intent(activity, PlayGamesSignInActivity.class)
                .putExtra(PlayGamesSignInActivity.SERVER_CLIENT_ID, resource("game_services_server_client_id"));
            startActivityForResult(call, intent, "signInResult");
        } catch (RuntimeException error) {
            signInInProgress = false;
            call.reject("Play Games sign-in unavailable.", "UNAVAILABLE");
        }
    }

    @ActivityCallback
    private void signInResult(PluginCall call, ActivityResult result) {
        signInInProgress = false;
        if (call == null) return;
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            call.reject("Play Games sign-in was cancelled.", "CANCELLED");
            return;
        }
        Intent data = result.getData();
        String code = result.getResultCode() == Activity.RESULT_OK && data != null
            ? data.getStringExtra(PlayGamesSignInActivity.SERVER_AUTH_CODE)
            : null;
        resolveCode(call, code);
    }

    private void requestCode(GamesSignInClient client, PluginCall call) {
        client.requestServerSideAccess(resource("game_services_server_client_id"), false).addOnCompleteListener(task -> {
            resolveCode(call, task.isSuccessful() ? task.getResult() : null);
        });
    }

    private void resolveCode(PluginCall call, String code) {
        if (code == null || code.isEmpty()) {
            call.reject("Play Games server access unavailable.", "UNAVAILABLE");
            return;
        }
        JSObject proof = new JSObject();
        proof.put("serverAuthCode", code);
        JSObject result = new JSObject();
        result.put("provider", "play_games");
        result.put("proof", proof);
        call.resolve(result);
    }
}
