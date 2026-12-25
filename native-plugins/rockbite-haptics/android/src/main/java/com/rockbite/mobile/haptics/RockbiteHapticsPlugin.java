package com.rockbite.mobile.haptics;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Short taps from the vibrator for the game controls. src/platform/haptics decides when and how
 * hard. Phones differ a lot, so one pulse is played the best way the motor offers:
 * tuned primitives (Pixel-class actuators), else a short pulse at the asked amplitude, else a
 * pulse whose length alone says how hard. Every pulse is sent as touch feedback, so the phone's
 * own "Touch feedback" setting still rules. See docs/platform/haptics.md.
 */
@CapacitorPlugin(name = "RockbiteHaptics")
public class RockbiteHapticsPlugin extends Plugin {
    /** Null on a device without a motor (most tablets): pulses resolve and nothing plays. */
    private Vibrator vibrator;
    private boolean primitives;
    private boolean lowTick;
    private boolean amplitude;
    private AudioAttributes touchAudio;

    @Override
    public void load() {
        Context context = getContext();
        Vibrator found;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager manager = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            found = manager == null ? null : manager.getDefaultVibrator();
        } else {
            found = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
        }
        if (found == null || !found.hasVibrator()) return;
        vibrator = found;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) amplitude = found.hasAmplitudeControl();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            primitives = found.areAllPrimitivesSupported(
                VibrationEffect.Composition.PRIMITIVE_TICK, VibrationEffect.Composition.PRIMITIVE_CLICK);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            lowTick = primitives && found.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_LOW_TICK);
        }
        touchAudio = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .build();
    }

    /** style: "soft" | "crisp" | "thud"; strength: 0 to 1. */
    @PluginMethod
    public void pulse(PluginCall call) {
        String style = call.getString("style", "");
        boolean soft = "soft".equals(style), thud = "thud".equals(style);
        if (!soft && !thud && !"crisp".equals(style)) {
            call.reject("Unknown haptic style: " + style, "UNKNOWN_STYLE");
            return;
        }
        Float given = call.getFloat("strength", 1f);
        float strength = given == null || given.isNaN() ? 1f : Math.max(0f, Math.min(1f, given));
        try {
            if (vibrator != null && strength > 0f) play(soft, thud, strength);
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("The vibrator refused the pulse.", "VIBRATOR_FAILED", error);
        }
    }

    @SuppressWarnings("deprecation")
    private void play(boolean soft, boolean thud, float strength) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            vibrator.vibrate(Math.max(1, Math.round((thud ? 16 : 7) * strength)));
            return;
        }
        VibrationEffect effect;
        if (primitives && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            int primitive = thud ? VibrationEffect.Composition.PRIMITIVE_CLICK
                : soft && lowTick ? VibrationEffect.Composition.PRIMITIVE_LOW_TICK
                : VibrationEffect.Composition.PRIMITIVE_TICK;
            effect = VibrationEffect.startComposition().addPrimitive(primitive, strength).compose();
        } else if (amplitude) {
            effect = VibrationEffect.createOneShot(thud ? 14 : soft ? 9 : 5, Math.max(1, Math.round(strength * 255)));
        } else {
            // An on/off motor: it barely spins up in a few milliseconds, so length is strength.
            effect = VibrationEffect.createOneShot(Math.max(1, Math.round((thud ? 16 : 7) * strength)), VibrationEffect.DEFAULT_AMPLITUDE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
        } else {
            vibrator.vibrate(effect, touchAudio);
        }
    }
}
