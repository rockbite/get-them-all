package com.rockbite.mobile.privacy;

import static org.junit.Assert.*;
import org.junit.Test;

public class ConsentDecisionTest {
    @Test public void requiresAllPersonalizationPurposesAndRespectsExplicitServiceDenial() {
        assertTrue(ConsentDecision.personalized(false, null, null, "1011"));
        for (String purposes : new String[]{"", "101", "0011", "1001", "1010", "1x11"})
            assertFalse(ConsentDecision.personalized(false, null, null, purposes));
        assertFalse(ConsentDecision.personalized(false, false, true, "1111"));
        assertFalse(ConsentDecision.personalized(false, true, null, "1001"));
    }

    @Test public void withoutTcfOnlyAResolvedServiceOrRegionalExemptionCanAllowAds() {
        assertFalse(ConsentDecision.personalized(false, null, null, ""));
        assertTrue(ConsentDecision.personalized(true, null, null, ""));
        assertTrue(ConsentDecision.personalized(false, true, null, ""));
        assertFalse(ConsentDecision.personalized(false, null, false, ""));
    }
}
