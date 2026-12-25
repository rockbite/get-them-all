package com.rockbite.mobile.firebaseidentity;

import android.os.CancellationSignal;
import android.util.Log;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginConfig;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseNetworkException;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.auth.AuthCredential;
import com.google.firebase.auth.AuthResult;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.FirebaseUser;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@CapacitorPlugin(name = "RockbiteFirebaseIdentity")
public final class RockbiteFirebaseIdentityPlugin extends Plugin {
    private static final String APP_NAME = "get-them-out-account-auth";
    private static final List<String> METHODS = Arrays.asList("google", "apple", "facebook");
    private static final AndroidAuthOperations OPERATIONS = new AndroidAuthOperations();
    private Proof active;
    private FirebaseAuth auth;
    private boolean warnedMissingConfig;
    private boolean destroyed;

    private static final class Proof {
        final AndroidAuthOperations.Invocation invocation;
        final PluginCall call;
        final String method;
        final String expectedUid;
        final boolean add;
        final CancellationSignal cancellation = new CancellationSignal();
        Runnable releaseProvider;
        boolean credentialReceived;
        boolean exchanged;

        Proof(AndroidAuthOperations.Invocation invocation, PluginCall call, String method, String expectedUid, boolean add) {
            this.invocation = invocation;
            this.call = call;
            this.method = method;
            this.expectedUid = expectedUid;
            this.add = add;
        }
    }

    @PluginMethod
    public void capabilities(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            var result = new JSObject();
            result.put("methods", new JSArray(methods()));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void proof(PluginCall call) {
        getActivity().runOnUiThread(() -> start(call));
    }

    private void start(PluginCall call) {
        if (destroyed) {
            reject(call, "AUTH_CANCELLED");
            return;
        }
        String method = call.getString("method", "");
        String mode = call.getString("mode", "");
        if (!methods().contains(method) || !Arrays.asList("link", "login", "add").contains(mode)) {
            reject(call, "AUTH_UNAVAILABLE");
            return;
        }
        FragmentActivity activity = getActivity();
        if (activity.isFinishing() || activity.isDestroyed()) {
            reject(call, "AUTH_CANCELLED");
            return;
        }
        var invocation = OPERATIONS.begin();
        if (invocation == null) {
            reject(call, "AUTH_BUSY");
            return;
        }
        var proof = new Proof(invocation, call, method, call.getString("expectedFirebaseUid", ""), mode.equals("add"));
        active = proof;
        try {
            if (auth == null) auth = openAuth();
            // A restored Apple task belongs to an earlier process, so it cannot produce proof.
            var restored = auth.getPendingAuthResult();
            if (OPERATIONS.recover(invocation, restored, settled -> restored.addOnCompleteListener(task -> settled.run()),
                auth::signOut, () -> fail(proof, "AUTH_CANCELLED"))) return;
            FirebaseUser linkUser = proof.add ? matchingUser(proof) : null;
            if (proof.add && linkUser == null) {
                fail(proof, "AUTH_RECONNECT_REQUIRED");
                return;
            }
            if (linkUser != null && hasProvider(linkUser, method)) {
                finish(proof, linkUser);
                return;
            }
            var callback = new AndroidCredentialCallback() {
                @Override
                public void success(AuthCredential credential) {
                    activity.runOnUiThread(() -> useCredential(proof, credential));
                }

                @Override
                public void failure(String code) {
                    activity.runOnUiThread(() -> {
                        if (!proof.credentialReceived) fail(proof, code);
                    });
                }
            };
            switch (method) {
                case "google" -> AndroidGoogleSignIn.request(activity, value("googleWebClientId"), proof.cancellation, callback);
                case "apple" -> acceptResult(proof, AndroidAppleSignIn.request(activity, auth, linkUser));
                case "facebook" -> {
                    Runnable release = AndroidFacebookSignIn.request(activity, callback);
                    if (OPERATIONS.isLive(proof.invocation)) proof.releaseProvider = release;
                    else release.run();
                }
            }
        } catch (RuntimeException error) {
            fail(proof, "AUTH_FAILED");
        }
    }

    private void useCredential(Proof proof, AuthCredential credential) {
        if (!OPERATIONS.isLive(proof.invocation) || proof.credentialReceived) return;
        proof.credentialReceived = true;
        try {
            if (proof.add) {
                FirebaseUser user = matchingUser(proof);
                if (user == null) fail(proof, "AUTH_RECONNECT_REQUIRED");
                else acceptResult(proof, user.linkWithCredential(credential));
            } else {
                acceptResult(proof, auth.signInWithCredential(credential));
            }
        } catch (RuntimeException error) {
            fail(proof, "AUTH_FAILED");
        }
    }

    private void acceptResult(Proof proof, Task<AuthResult> exchange) {
        FirebaseAuth namedAuth = auth;
        OPERATIONS.watch(proof.invocation, settled -> exchange.addOnCompleteListener(task -> settled.run()),
            () -> {
                if (exchange.isSuccessful()) namedAuth.signOut();
            },
            () -> {
                if (exchange.isSuccessful() && exchange.getResult().getUser() != null) {
                    proof.exchanged = true;
                    finish(proof, exchange.getResult().getUser());
                } else {
                    fail(proof, errorCode(exchange.getException()));
                }
            });
    }

    private void finish(Proof proof, FirebaseUser user) {
        if (!OPERATIONS.isLive(proof.invocation)) return;
        if (user.isAnonymous() || !hasProvider(user, proof.method) || !stillCurrent(proof, user)) {
            fail(proof, "AUTH_WRONG_IDENTITY");
            return;
        }
        var refresh = user.getIdToken(true);
        Runnable quarantine = proof.exchanged ? auth::signOut : () -> {};
        OPERATIONS.watch(proof.invocation, settled -> refresh.addOnCompleteListener(task -> settled.run()),
            quarantine, () -> {
                if (!refresh.isSuccessful()) {
                    fail(proof, errorCode(refresh.getException()));
                    return;
                }
                String token = refresh.getResult().getToken();
                if (token == null || token.isEmpty() || !stillCurrent(proof, user)) {
                    fail(proof, "AUTH_WRONG_IDENTITY");
                    return;
                }
                var result = new JSObject();
                result.put("idToken", token);
                result.put("firebaseUid", user.getUid());
                result.put("method", proof.method);
                result.put("operation", proof.add ? "link" : "signIn");
                end(proof);
                proof.call.resolve(result);
            });
    }

    private FirebaseUser matchingUser(Proof proof) {
        FirebaseUser user = auth.getCurrentUser();
        return user != null && !user.isAnonymous() && proof.expectedUid.equals(user.getUid()) ? user : null;
    }

    private boolean stillCurrent(Proof proof, FirebaseUser user) {
        FirebaseUser current = auth.getCurrentUser();
        return current != null && current.getUid().equals(user.getUid()) &&
            (!proof.add || proof.expectedUid.equals(user.getUid()));
    }

    private static boolean hasProvider(FirebaseUser user, String method) {
        for (var provider : user.getProviderData()) {
            if (provider.getProviderId().equals(method + ".com")) return true;
        }
        return false;
    }

    private FirebaseAuth openAuth() {
        FirebaseApp app = FirebaseApp.getApps(getContext()).stream()
            .filter(candidate -> APP_NAME.equals(candidate.getName())).findFirst().orElseGet(() -> {
                var options = new FirebaseOptions.Builder()
                    .setApplicationId(value("androidAppId"))
                    .setApiKey(value("androidApiKey"))
                    .setProjectId(value("projectId"))
                    .setGcmSenderId(value("senderId"))
                    .build();
                return FirebaseApp.initializeApp(getContext(), options, APP_NAME);
            });
        return FirebaseAuth.getInstance(app);
    }

    private List<String> methods() {
        var requested = new HashSet<>(Arrays.asList(value("providers").split("\\s*,\\s*")));
        requested.retainAll(METHODS);
        if (requested.isEmpty()) return Collections.emptyList();
        String sender = value("senderId");
        if (!sender.matches("[0-9]+") || !value("androidAppId").matches("1:" + sender + ":android:[0-9a-f]+") ||
            !value("androidApiKey").matches("AIza[A-Za-z0-9_-]{35}") || !value("projectId").matches("[a-z][a-z0-9-]+")) {
            warnMissingConfig();
            return Collections.emptyList();
        }
        Set<String> supported = new HashSet<>(requested);
        if (!value("googleWebClientId").matches("[0-9]+-[a-z0-9]+\\.apps\\.googleusercontent\\.com")) supported.remove("google");
        if (!getContext().getResources().getBoolean(R.bool.rockbite_facebook_login_enabled)) supported.remove("facebook");
        if (requested.size() != supported.size()) warnMissingConfig();
        return METHODS.stream().filter(supported::contains).collect(Collectors.toList());
    }

    private void warnMissingConfig() {
        if (warnedMissingConfig) return;
        warnedMissingConfig = true;
        Log.w("RockbiteFirebaseIdentity", "Sign-in configuration is incomplete for this build.");
    }

    private String value(String key) {
        PluginConfig config = getConfig();
        return config.getString(key, "").trim();
    }

    private static String errorCode(Exception error) {
        if (error instanceof FirebaseNetworkException) return "AUTH_CONNECTION";
        if (error instanceof FirebaseAuthException authError) {
            return switch (authError.getErrorCode()) {
                case "ERROR_WEB_CONTEXT_CANCELED" -> "AUTH_CANCELLED";
                case "ERROR_WEB_CONTEXT_ALREADY_PRESENTED" -> "AUTH_BUSY";
                case "ERROR_ACCOUNT_EXISTS_WITH_DIFFERENT_CREDENTIAL", "ERROR_EMAIL_ALREADY_IN_USE", "ERROR_CREDENTIAL_ALREADY_IN_USE" -> "AUTH_CREDENTIAL_IN_USE";
                case "ERROR_INVALID_USER_TOKEN", "ERROR_USER_TOKEN_EXPIRED", "ERROR_REQUIRES_RECENT_LOGIN" -> "AUTH_RECONNECT_REQUIRED";
                case "ERROR_OPERATION_NOT_ALLOWED", "ERROR_APP_NOT_AUTHORIZED" -> "AUTH_UNAVAILABLE";
                default -> "AUTH_FAILED";
            };
        }
        return "AUTH_FAILED";
    }

    private static void reject(PluginCall call, String code) {
        call.reject("Sign-in did not complete.", code);
    }

    private void fail(Proof proof, String code) {
        if (!OPERATIONS.isLive(proof.invocation)) return;
        end(proof);
        reject(proof.call, code);
    }

    private void end(Proof proof) {
        active = null;
        OPERATIONS.release(proof.invocation);
        if (proof.releaseProvider != null) proof.releaseProvider.run();
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        Proof proof = active;
        if (proof == null) return;
        fail(proof, "AUTH_CANCELLED");
        proof.cancellation.cancel();
    }
}
