package com.rockbite.mobile.firebaseidentity;

import java.lang.ref.WeakReference;
import java.util.function.Consumer;

/** Main-thread ownership of operations that can change the process-wide named Firebase session. */
final class AndroidAuthOperations {
    static final class Invocation {
        private PendingTask pending;
        private boolean abandoned;
    }

    private static final class PendingTask {
        final Runnable quarantine;
        Runnable onResult;

        PendingTask(Runnable quarantine, Runnable onResult) {
            this.quarantine = quarantine;
            this.onResult = onResult;
        }
    }

    private Invocation active;
    private WeakReference<Object> drainedRecovery = new WeakReference<>(null);

    Invocation begin() {
        if (active != null) return null;
        active = new Invocation();
        return active;
    }

    boolean isLive(Invocation invocation) {
        return active == invocation && !invocation.abandoned;
    }

    void release(Invocation invocation) {
        if (!isLive(invocation)) return;
        if (invocation.pending == null) {
            active = null;
        } else {
            invocation.abandoned = true;
            // The Firebase task owns no bridge after the JS call is cancelled.
            invocation.pending.onResult = null;
        }
    }

    void watch(Invocation invocation, Consumer<Runnable> whenSettled, Runnable quarantine, Runnable onResult) {
        var pending = new PendingTask(quarantine, onResult);
        invocation.pending = pending;
        whenSettled.accept(() -> settle(invocation, pending));
    }

    private void settle(Invocation invocation, PendingTask pending) {
        if (active != invocation || invocation.pending != pending) return;
        invocation.pending = null;
        if (invocation.abandoned) {
            pending.quarantine.run();
            active = null;
        } else {
            pending.onResult.run();
        }
    }

    boolean recover(Invocation invocation, Object task, Consumer<Runnable> whenSettled, Runnable quarantine, Runnable onDiscarded) {
        if (task == null || task == drainedRecovery.get()) return false;
        // Firebase can return the same completed task for an hour. Keep its identity without retaining its result.
        Runnable discard = () -> {
            quarantine.run();
            drainedRecovery = new WeakReference<>(task);
        };
        watch(invocation, whenSettled, discard, () -> {
            discard.run();
            onDiscarded.run();
        });
        return true;
    }
}
