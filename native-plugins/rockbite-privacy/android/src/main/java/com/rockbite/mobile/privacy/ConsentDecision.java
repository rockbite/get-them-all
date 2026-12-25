package com.rockbite.mobile.privacy;

final class ConsentDecision {
    private ConsentDecision() {}

    static boolean personalized(boolean exempt, Boolean appLovin, Boolean advertising, String purposes) {
        if (Boolean.FALSE.equals(appLovin)) return false;
        if (exempt) return true;
        // Device access, profile creation and personalized ad selection.
        if (!purposes.isEmpty()) return purposes.matches("[01]{4,}") && purposes.charAt(0) == '1'
            && purposes.charAt(2) == '1' && purposes.charAt(3) == '1';
        return Boolean.TRUE.equals(appLovin != null ? appLovin : advertising);
    }
}
