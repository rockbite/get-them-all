package com.rockbite.mobile.securestore;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Backend session tokens encrypted with a non-exportable Android Keystore AES-GCM key; only ciphertext is stored. */
@CapacitorPlugin(name = "RockbiteSecureStore")
public class RockbiteSecureStorePlugin extends Plugin {
    private static final String KEY_ALIAS = "getthemout_account_sessions";
    private static final String PREFS = "getthemout_secure_store";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) store.getEntry(KEY_ALIAS, null)).getSecretKey();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return generator.generateKey();
    }

    private static String validKey(PluginCall call) {
        String key = call.getString("key");
        return key == null || key.isEmpty() || key.length() > 128 ? null : key;
    }

    @PluginMethod
    public void get(PluginCall call) {
        String name = validKey(call);
        if (name == null) { call.reject("Invalid key"); return; }
        String stored = prefs().getString(name, null);
        JSObject result = new JSObject();
        if (stored == null) { result.put("value", null); call.resolve(result); return; }
        try {
            byte[] data = Base64.decode(stored, Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, data, 0, 12));
            result.put("value", new String(cipher.doFinal(data, 12, data.length - 12), StandardCharsets.UTF_8));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Secure storage read failed.", error);
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        String name = validKey(call);
        String value = call.getString("value");
        if (name == null || value == null || value.length() > 16384) { call.reject("Invalid value"); return; }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = cipher.getIV();
            byte[] sealed = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[iv.length + sealed.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(sealed, 0, out, iv.length, sealed.length);
            // commit(): the token must be durable before the caller relies on it.
            if (!prefs().edit().putString(name, Base64.encodeToString(out, Base64.NO_WRAP)).commit()) throw new IllegalStateException("commit failed");
            call.resolve();
        } catch (Exception error) {
            call.reject("Secure storage write failed.", error);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String name = validKey(call);
        if (name == null) { call.reject("Invalid key"); return; }
        if (!prefs().edit().remove(name).commit()) { call.reject("Secure storage delete failed."); return; }
        call.resolve();
    }
}
