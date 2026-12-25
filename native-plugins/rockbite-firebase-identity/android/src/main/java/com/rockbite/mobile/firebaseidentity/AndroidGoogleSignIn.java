package com.rockbite.mobile.firebaseidentity;

import android.app.Activity;
import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.auth.GoogleAuthProvider;

final class AndroidGoogleSignIn {
    private AndroidGoogleSignIn() {}

    static void request(Activity activity, String serverClientId, CancellationSignal cancellation,
                        AndroidCredentialCallback callback) {
        // The explicit Google button requests an account chooser, including accounts new to this app.
        var option = new GetSignInWithGoogleOption.Builder(serverClientId).build();
        var request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        CredentialManager.create(activity).getCredentialAsync(activity, request, cancellation, ContextCompat.getMainExecutor(activity),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse result) {
                    if (!(result.getCredential() instanceof CustomCredential credential) ||
                        !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                        callback.failure("AUTH_FAILED");
                        return;
                    }
                    try {
                        String token = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
                        callback.success(GoogleAuthProvider.getCredential(token, null));
                    } catch (Exception error) {
                        callback.failure("AUTH_FAILED");
                    }
                }

                @Override
                public void onError(GetCredentialException error) {
                    if (error instanceof GetCredentialCancellationException) callback.failure("AUTH_CANCELLED");
                    else if (error instanceof GetCredentialUnsupportedException ||
                        error instanceof GetCredentialProviderConfigurationException) callback.failure("AUTH_UNAVAILABLE");
                    else callback.failure("AUTH_FAILED");
                }
            });
    }
}
