package com.rockbite.mobile.firebaseidentity;

import androidx.activity.result.ActivityResultRegistryOwner;
import androidx.fragment.app.FragmentActivity;
import com.facebook.CallbackManager;
import com.facebook.FacebookCallback;
import com.facebook.FacebookException;
import com.facebook.FacebookSdk;
import com.facebook.login.LoginManager;
import com.facebook.login.LoginResult;
import com.google.firebase.auth.FacebookAuthProvider;
import java.util.Collections;

final class AndroidFacebookSignIn {
    private AndroidFacebookSignIn() {}

    @SuppressWarnings("deprecation")
    static Runnable request(FragmentActivity activity, AndroidCredentialCallback callback) {
        if (!FacebookSdk.isInitialized()) {
            FacebookSdk.sdkInitialize(activity.getApplicationContext());
        }
        // The same defaults are in the merged manifest, before sdkInitialize can run.
        FacebookSdk.setAutoLogAppEventsEnabled(false);
        FacebookSdk.setAdvertiserIDCollectionEnabled(false);
        var manager = LoginManager.getInstance();
        var callbacks = CallbackManager.Factory.create();
        manager.logOut();
        manager.registerCallback(callbacks, new FacebookCallback<LoginResult>() {
            @Override
            public void onSuccess(LoginResult result) {
                callback.success(FacebookAuthProvider.getCredential(result.getAccessToken().getToken()));
            }

            @Override
            public void onCancel() {
                callback.failure("AUTH_CANCELLED");
            }

            @Override
            public void onError(FacebookException error) {
                callback.failure("AUTH_FAILED");
            }
        });
        Runnable release = () -> {
            manager.unregisterCallback(callbacks);
            manager.logOut();
        };
        try {
            manager.logInWithReadPermissions((ActivityResultRegistryOwner) activity, callbacks, Collections.singletonList("public_profile"));
            return release;
        } catch (RuntimeException error) {
            release.run();
            throw error;
        }
    }
}
