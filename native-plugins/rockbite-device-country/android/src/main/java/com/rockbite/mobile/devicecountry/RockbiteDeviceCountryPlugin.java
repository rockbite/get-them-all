package com.rockbite.mobile.devicecountry;

import android.content.Context;
import android.os.Build;
import android.telephony.TelephonyManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/** Coarse current network country; no location permission or language/SIM-country inference. */
@CapacitorPlugin(name = "RockbiteDeviceCountry")
public class RockbiteDeviceCountryPlugin extends Plugin {
    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        JSObject result = new JSObject();
        result.put("deviceModel", Build.MODEL);
        result.put("osVersion", "Android " + Build.VERSION.RELEASE);
        call.resolve(result);
    }

    @PluginMethod
    public void getCountry(PluginCall call) {
        try {
            TelephonyManager telephony = (TelephonyManager) getContext().getSystemService(Context.TELEPHONY_SERVICE);
            String country = telephony == null ? null : telephony.getNetworkCountryIso();
            JSObject result = new JSObject();
            if (country != null && country.matches("[a-zA-Z]{2}") && !country.equalsIgnoreCase("zz")) {
                result.put("country", country.toUpperCase(Locale.ROOT));
            }
            call.resolve(result);
        } catch (RuntimeException error) {
            call.reject("Network country is unavailable", error);
        }
    }
}
