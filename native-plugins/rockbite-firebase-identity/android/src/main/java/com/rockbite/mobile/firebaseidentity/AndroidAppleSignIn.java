package com.rockbite.mobile.firebaseidentity;

import android.app.Activity;
import com.google.android.gms.tasks.Task;
import com.google.firebase.auth.AuthResult;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.OAuthProvider;

final class AndroidAppleSignIn {
    private AndroidAppleSignIn() {}

    static Task<AuthResult> request(Activity activity, FirebaseAuth auth, FirebaseUser linkUser) {
        // Firebase binds the browser redirect to the named auth app and to this task's OAuth operation.
        var provider = OAuthProvider.newBuilder("apple.com", auth).build();
        return linkUser == null
            ? auth.startActivityForSignInWithProvider(activity, provider)
            : linkUser.startActivityForLinkWithProvider(activity, provider);
    }
}
