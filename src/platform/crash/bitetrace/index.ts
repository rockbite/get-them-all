// Vendored Rockbite BiteTrace browser SDK 0.1.0 (first-party, not on npm); same source as the other Rockbite games.
import type {
    BiteTraceBreadcrumb,
    BiteTraceEvent,
    BiteTraceLevel,
    BiteTraceLog,
    BiteTraceUser
} from "./contracts";
import {parseStack} from "./stack";

export type EventHint = Partial<
    Pick<
        BiteTraceEvent,
        | "level"
        | "user"
        | "tags"
        | "contexts"
        | "extra"
        | "fingerprint"
        | "session_id"
    >
> & {
    handled?: boolean;
    mechanism?: string;
};

export interface BiteTraceOptions {
    endpoint: string;
    publicKey?: string;
    serverKey?: string;
    release?: string;
    environment?: string;
    platform?: string;
    sampleRate?: number;
    maxBreadcrumbs?: number;
    autoInstall?: boolean;
    beforeSend?: (
        event: BiteTraceEvent,
    ) => BiteTraceEvent | null | Promise<BiteTraceEvent | null>;
    fetch?: typeof globalThis.fetch;
}

interface Scope {
    user?: BiteTraceUser;
    tags: Record<string, string>;
    contexts: Record<string, unknown>;
    extra: Record<string, unknown>;
}

const SDK_VERSION = "0.1.0";

function runtime(): BiteTraceEvent["runtime"] {
    if (typeof navigator !== "undefined") {
        return {name: "browser", version: navigator.userAgent};
    }
    const nodeProcess = (
        globalThis as { process?: { versions?: { node?: string } } }
    ).process;
    if (nodeProcess?.versions?.node) {
        return {name: "node", version: nodeProcess.versions.node};
    }
    return {name: "javascript"};
}

function errorValue(value: unknown): Error {
    if (value instanceof Error) return value;
    if (typeof value === "string") return new Error(value);
    try {
        return new Error(JSON.stringify(value));
    } catch {
        return new Error(String(value));
    }
}

export class BiteTraceClient {
    readonly #options: Required<
        Pick<BiteTraceOptions, "sampleRate" | "maxBreadcrumbs" | "autoInstall">
    > &
        BiteTraceOptions;
    readonly #scope: Scope = {tags: {}, contexts: {}, extra: {}};
    readonly #breadcrumbs: BiteTraceBreadcrumb[] = [];
    readonly #pending = new Set<Promise<void>>();
    readonly #removers: Array<() => void> = [];

    constructor(options: BiteTraceOptions) {
        if (!options.publicKey && !options.serverKey) {
            throw new Error("BiteTrace requires either publicKey or serverKey");
        }
        if (options.publicKey && options.serverKey) {
            throw new Error("Use publicKey in clients or serverKey on servers, not both");
        }
        this.#options = {
            sampleRate: 1,
            maxBreadcrumbs: 100,
            autoInstall: typeof window !== "undefined",
            ...options,
            endpoint: options.endpoint.replace(/\/$/, ""),
        };
        if (this.#options.autoInstall) this.installGlobalHandlers();
    }

    setUser(user: BiteTraceUser | null): void {
        this.#scope.user = user ?? undefined;
    }

    setTag(key: string, value: string): void {
        this.#scope.tags[key] = value;
    }

    setContext(key: string, value: unknown): void {
        this.#scope.contexts[key] = value;
    }

    setExtra(key: string, value: unknown): void {
        this.#scope.extra[key] = value;
    }

    addBreadcrumb(breadcrumb: Omit<BiteTraceBreadcrumb, "timestamp"> & {
        timestamp?: string;
    }): void {
        this.#breadcrumbs.push({
            ...breadcrumb,
            timestamp: breadcrumb.timestamp ?? new Date().toISOString(),
        });
        if (this.#breadcrumbs.length > this.#options.maxBreadcrumbs) {
            this.#breadcrumbs.splice(
                0,
                this.#breadcrumbs.length - this.#options.maxBreadcrumbs,
            );
        }
    }

    captureException(exception: unknown, hint: EventHint = {}): string {
        const error = errorValue(exception);
        return this.captureEvent({
            ...hint,
            message: error.message,
            exception: {
                type: error.name || "Error",
                value: error.message,
                handled: hint.handled ?? true,
                mechanism: hint.mechanism ?? "generic",
                stacktrace: {
                    frames: parseStack(error.stack),
                    raw: error.stack,
                },
            },
            level: hint.level ?? "error",
        });
    }

    captureMessage(
        message: string,
        level: BiteTraceLevel = "info",
        hint: EventHint = {},
    ): string {
        return this.captureEvent({...hint, message, level});
    }

    log(
        message: string,
        level: BiteTraceLevel = "info",
        data: Pick<
            BiteTraceLog,
            "tags" | "contexts" | "user" | "session_id"
        > = {},
    ): string {
        const eventId = crypto.randomUUID();
        const entry: BiteTraceLog = {
            event_type: "log",
            event_id: eventId,
            timestamp: new Date().toISOString(),
            level,
            message,
            platform: this.#options.platform ?? "javascript",
            release: this.#options.release,
            environment: this.#options.environment,
            user: data.user ?? this.#scope.user,
            session_id: data.session_id,
            tags: {...this.#scope.tags, ...data.tags},
            contexts: {...this.#scope.contexts, ...data.contexts},
            sdk: {name: "@bitetrace/sdk", version: SDK_VERSION},
        };
        const task = this.#send(entry).catch(() => undefined);
        this.#pending.add(task);
        void task.finally(() => this.#pending.delete(task));
        return eventId;
    }

    captureEvent(partial: BiteTraceEvent): string {
        const eventId = partial.event_id ?? crypto.randomUUID();
        if (Math.random() > this.#options.sampleRate) return eventId;

        const event: BiteTraceEvent = {
            event_id: eventId,
            timestamp: new Date().toISOString(),
            level: "error",
            platform: this.#options.platform ?? "javascript",
            runtime: runtime(),
            release: this.#options.release,
            environment: this.#options.environment,
            user: this.#scope.user,
            breadcrumbs: [...this.#breadcrumbs],
            sdk: {name: "@bitetrace/sdk", version: SDK_VERSION},
            ...partial,
            tags: {...this.#scope.tags, ...partial.tags},
            contexts: {...this.#scope.contexts, ...partial.contexts},
            extra: {...this.#scope.extra, ...partial.extra},
        };

        const task = this.#send(event).catch(() => undefined);
        this.#pending.add(task);
        void task.finally(() => this.#pending.delete(task));
        return eventId;
    }

    installGlobalHandlers(): () => void {
        if (typeof window === "undefined" || this.#removers.length > 0) {
            return () => this.close();
        }

        const onError = (event: ErrorEvent) => {
            this.captureException(event.error ?? event.message, {
                handled: false,
                mechanism: "window.onerror",
                contexts: {
                    browser_error: {
                        filename: event.filename,
                        lineno: event.lineno,
                        colno: event.colno,
                    },
                },
            });
        };
        const onRejection = (event: PromiseRejectionEvent) => {
            this.captureException(event.reason, {
                handled: false,
                mechanism: "unhandledrejection",
            });
        };

        window.addEventListener("error", onError);
        window.addEventListener("unhandledrejection", onRejection);
        this.#removers.push(
            () => window.removeEventListener("error", onError),
            () => window.removeEventListener("unhandledrejection", onRejection),
        );
        return () => this.close();
    }

    async flush(): Promise<void> {
        await Promise.all([...this.#pending]);
    }

    close(): void {
        for (const remove of this.#removers.splice(0)) remove();
    }

    async #send(initialEvent: BiteTraceEvent | BiteTraceLog): Promise<void> {
        const event =
            initialEvent.event_type !== "log" && this.#options.beforeSend
                ? await this.#options.beforeSend(initialEvent)
                : initialEvent;
        if (!event) return;

        const requestFetch = this.#options.fetch ?? globalThis.fetch;
        const headers = new Headers({"content-type": "application/json"});
        if (this.#options.serverKey) {
            headers.set("authorization", `Bearer ${this.#options.serverKey}`);
        } else if (this.#options.publicKey) {
            headers.set("x-bitetrace-key", this.#options.publicKey);
        }

        const response = await requestFetch(
            `${this.#options.endpoint}/api/v1/envelopes`,
            {
                method: "POST",
                headers,
                body: JSON.stringify(event),
                keepalive: typeof window !== "undefined",
            },
        );
        if (!response.ok) {
            throw new Error(`BiteTrace ingestion failed with HTTP ${response.status}`);
        }
    }
}

let defaultClient: BiteTraceClient | undefined;

export function init(options: BiteTraceOptions): BiteTraceClient {
    defaultClient?.close();
    defaultClient = new BiteTraceClient(options);
    return defaultClient;
}

export function captureException(
    exception: unknown,
    hint?: EventHint,
): string {
    if (!defaultClient) throw new Error("Call BiteTrace.init() first");
    return defaultClient.captureException(exception, hint);
}

export function captureMessage(
    message: string,
    level?: BiteTraceLevel,
    hint?: EventHint,
): string {
    if (!defaultClient) throw new Error("Call BiteTrace.init() first");
    return defaultClient.captureMessage(message, level, hint);
}

export function log(
    message: string,
    level?: BiteTraceLevel,
    data?: Pick<BiteTraceLog, "tags" | "contexts" | "user" | "session_id">,
): string {
    if (!defaultClient) throw new Error("Call BiteTrace.init() first");
    return defaultClient.log(message, level, data);
}

export function setUser(user: BiteTraceUser | null): void {
    if (!defaultClient) throw new Error("Call BiteTrace.init() first");
    defaultClient.setUser(user);
}

export function setTag(key: string, value: string): void {
    if (!defaultClient) throw new Error("Call BiteTrace.init() first");
    defaultClient.setTag(key, value);
}

export function addBreadcrumb(
    breadcrumb: Omit<BiteTraceBreadcrumb, "timestamp"> & { timestamp?: string },
): void {
    if (!defaultClient) throw new Error("Call BiteTrace.init() first");
    defaultClient.addBreadcrumb(breadcrumb);
}
