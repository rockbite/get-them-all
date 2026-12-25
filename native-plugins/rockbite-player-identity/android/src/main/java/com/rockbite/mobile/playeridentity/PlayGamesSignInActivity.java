package com.rockbite.mobile.playeridentity;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import com.google.android.gms.games.GamesSignInClient;
import com.google.android.gms.games.PlayGames;

/** Supplies a foreground activity transition after lazy Play Games SDK initialization. */
public final class PlayGamesSignInActivity extends Activity {
    static final String SERVER_CLIENT_ID = "serverClientId";
    static final String SERVER_AUTH_CODE = "serverAuthCode";

    private boolean started;
    private boolean resumed;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // An interrupted sign-in can be retried from the game without starting a second request.
        if (savedInstanceState != null) finish();
    }

    @Override
    protected void onPostResume() {
        super.onPostResume();
        resumed = true;
        // Let the SDK's ActivityLifecycleCallbacks register this foreground activity first.
        getWindow().getDecorView().post(this::startSignIn);
    }

    @Override
    protected void onPause() {
        resumed = false;
        super.onPause();
    }

    private boolean canComplete() {
        return !isFinishing() && !isDestroyed();
    }

    private void startSignIn() {
        if (started || !resumed || !canComplete()) return;
        started = true;
        GamesSignInClient client = PlayGames.getGamesSignInClient(this);
        client.isAuthenticated().addOnCompleteListener(state -> {
            if (!canComplete()) return;
            if (state.isSuccessful() && state.getResult().isAuthenticated()) {
                requestCode(client);
                return;
            }
            client.signIn().addOnCompleteListener(signIn -> {
                if (!canComplete()) return;
                if (signIn.isSuccessful() && signIn.getResult().isAuthenticated()) requestCode(client);
                else finish();
            });
        });
    }

    private void requestCode(GamesSignInClient client) {
        String serverClientId = getIntent().getStringExtra(SERVER_CLIENT_ID);
        client.requestServerSideAccess(serverClientId, false).addOnCompleteListener(task -> {
            if (!canComplete()) return;
            String code = task.isSuccessful() ? task.getResult() : null;
            if (code == null || code.isEmpty()) {
                setResult(RESULT_FIRST_USER);
            } else {
                setResult(RESULT_OK, new Intent().putExtra(SERVER_AUTH_CODE, code));
            }
            finish();
        });
    }
}
