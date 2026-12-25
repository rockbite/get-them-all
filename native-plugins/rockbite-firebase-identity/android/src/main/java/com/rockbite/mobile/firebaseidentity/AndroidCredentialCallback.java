package com.rockbite.mobile.firebaseidentity;

import com.google.firebase.auth.AuthCredential;

interface AndroidCredentialCallback {
    void success(AuthCredential credential);
    void failure(String code);
}
