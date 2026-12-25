package com.rockbite.mobile.firebaseidentity;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AndroidAuthOperationsTest {
    @Test
    public void destroyedBridgeHoldsExchangeUntilLateResultIsQuarantined() {
        var operations = new AndroidAuthOperations();
        var firebase = new FakeFirebaseSession();
        var destroyedBridge = operations.begin();
        var appleExchange = new DelayedTask();
        operations.watch(destroyedBridge, appleExchange::listen, firebase::signOut,
            () -> { throw new AssertionError("Destroyed bridge received a result"); });

        operations.release(destroyedBridge);
        assertFalse(operations.isLive(destroyedBridge));
        assertNull(operations.begin());

        firebase.user = "stale-apple";
        appleExchange.complete();
        assertNull(firebase.user);
        assertEquals(1, firebase.signOuts);

        var newBridge = operations.begin();
        assertNotNull(newBridge);
        firebase.user = "fresh-google";
        operations.release(destroyedBridge);
        assertTrue(operations.isLive(newBridge));
        assertEquals("fresh-google", firebase.user);
        operations.release(newBridge);
    }

    @Test
    public void cachedRecoveryTaskCannotSignOutALaterBridgeSession() {
        var operations = new AndroidAuthOperations();
        var firebase = new FakeFirebaseSession();
        var sdkRecovery = new DelayedTask();
        var firstBridge = operations.begin();
        assertTrue(operations.recover(firstBridge, sdkRecovery, sdkRecovery::listen,
            firebase::signOut, () -> operations.release(firstBridge)));

        firebase.user = "interrupted-apple";
        sdkRecovery.complete();
        assertNull(firebase.user);
        assertEquals(1, firebase.signOuts);

        var explicitGoogle = operations.begin();
        assertNotNull(explicitGoogle);
        firebase.user = "fresh-google";
        operations.release(explicitGoogle);

        var nextBridge = operations.begin();
        assertNotNull(nextBridge);
        assertFalse(operations.recover(nextBridge, sdkRecovery, sdkRecovery::listen,
            firebase::signOut, () -> operations.release(nextBridge)));
        assertTrue(operations.isLive(nextBridge));
        assertEquals("fresh-google", firebase.user);
        assertEquals(1, firebase.signOuts);
        operations.release(nextBridge);
    }

    private static final class FakeFirebaseSession {
        String user;
        int signOuts;

        void signOut() {
            user = null;
            signOuts++;
        }
    }

    private static final class DelayedTask {
        private Runnable listener;
        private boolean completed;

        void listen(Runnable settled) {
            if (completed) settled.run();
            else listener = settled;
        }

        void complete() {
            completed = true;
            listener.run();
        }
    }
}
