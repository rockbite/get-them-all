import { parentPort, workerData } from "node:worker_threads";

import { normalizeMutationSource, validateMutationMetadata } from "./source.mjs";

const MAX_SEQUENCE_SOURCES = 8;
const VM_MEMORY_BYTES = 128 * 1024 * 1024;
const VM_STACK_BYTES = 1024 * 1024;
const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024;

// Construct these before any author module executes, then retain their handles.
const SERIALIZER_SOURCE = `(() => {
  const ownKeys = Reflect.ownKeys;
  const descriptor = Object.getOwnPropertyDescriptor;
  const prototype = Object.getPrototypeOf;
  const isArray = Array.isArray;
  const plainPrototype = Object.prototype;
  const arrayPrototype = Array.prototype;
  const quote = JSON.stringify;
  const finite = Number.isFinite;
  const negativeZero = Object.is;
  return function serialize(root) {
    const ancestors = [];
    function encode(value) {
      if (value === null || typeof value === "boolean" || typeof value === "string") return quote(value);
      if (typeof value === "number") {
        if (!finite(value)) throw new Error("Non-finite mutation value.");
        return negativeZero(value, -0) ? "0" : quote(value);
      }
      if (typeof value !== "object") throw new Error("Unsupported mutation value.");
      for (let index = 0; index < ancestors.length; index++) {
        if (ancestors[index] === value) throw new Error("Cyclic mutation value.");
      }
      ancestors[ancestors.length] = value;
      try {
        if (isArray(value)) {
          if (prototype(value) !== arrayPrototype || ownKeys(value).length !== value.length + 1) {
            throw new Error("Mutation arrays must be dense plain arrays.");
          }
          const values = [];
          for (let index = 0; index < value.length; index++) {
            const entry = descriptor(value, String(index));
            if (!entry || !("value" in entry)) throw new Error("Sparse or accessor mutation array.");
            values[values.length] = encode(entry.value);
          }
          return "[" + values.join(",") + "]";
        }
        const kind = prototype(value);
        if (kind !== plainPrototype && kind !== null) throw new Error("Mutation objects must be plain.");
        const names = ownKeys(value);
        const sorted = [];
        for (const name of names) {
          if (typeof name !== "string") throw new Error("Symbol mutation key.");
          let position = sorted.length;
          while (position > 0 && sorted[position - 1] > name) {
            sorted[position] = sorted[position - 1];
            position--;
          }
          sorted[position] = name;
        }
        const fields = [];
        for (const name of sorted) {
          const entry = descriptor(value, name);
          if (!entry || !("value" in entry) || !entry.enumerable) {
            throw new Error("Accessor or hidden mutation property.");
          }
          fields[fields.length] = quote(name) + ":" + encode(entry.value);
        }
        return "{" + fields.join(",") + "}";
      } finally {
        ancestors.length--;
      }
    }
    return encode(root);
  };
})()`;

const FREEZER_SOURCE = `(() => {
  const ownKeys = Reflect.ownKeys;
  const descriptor = Object.getOwnPropertyDescriptor;
  const freeze = Object.freeze;
  const isFrozen = Object.isFrozen;
  return function deepFreeze(value) {
    if (value && typeof value === "object" && !isFrozen(value)) {
      for (const key of ownKeys(value)) {
        const entry = descriptor(value, key);
        if (!entry || !("value" in entry)) throw new Error("Context must be plain data.");
        deepFreeze(entry.value);
      }
      freeze(value);
    }
    return value;
  };
})()`;

function unwrap(vm, result) {
  if (result.error) {
    const message = vm.dump(result.error);
    result.error.dispose();
    throw new Error(typeof message === "string" ? message : JSON.stringify(message));
  }
  return result.value;
}

function guestJson(vm, serializer, handle) {
  const result = unwrap(vm, vm.callFunction(serializer, vm.undefined, handle));
  try {
    const json = vm.getString(result);
    if (Buffer.byteLength(json, "utf8") > MAX_SNAPSHOT_BYTES) {
      throw new Error("Mutation snapshot exceeds 8 MiB.");
    }
    return JSON.parse(json);
  } finally {
    result.dispose();
  }
}

function guestValue(vm, parse, value) {
  const text = vm.newString(JSON.stringify(value));
  try {
    return unwrap(vm, vm.callFunction(parse, vm.undefined, text));
  } finally {
    text.dispose();
  }
}

function disableAmbientApis(vm) {
  const math = vm.getProp(vm.global, "Math");
  try {
    vm.setProp(math, "random", vm.undefined);
  } finally {
    math.dispose();
  }
  const hardened = unwrap(vm, vm.evalCode(`
    for (const value of [Object, Array, Function, String, Number, Boolean,
      BigInt, RegExp, Map, Set, Object.prototype, Array.prototype,
      Function.prototype, String.prototype, Number.prototype,
      Boolean.prototype, BigInt.prototype, RegExp.prototype,
      Map.prototype, Set.prototype, Math, JSON, Reflect]) {
      Object.freeze(value);
    }
  `));
  hardened.dispose();
  for (const name of [
    "Date", "Temporal", "Intl", "performance", "crypto", "fetch", "WebAssembly",
    "SharedArrayBuffer", "Atomics", "WeakRef", "FinalizationRegistry", "process", "require",
    "setTimeout", "setInterval", "clearTimeout", "clearInterval", "queueMicrotask",
    "eval", "Function", "Promise",
  ]) vm.setProp(vm.global, name, vm.undefined);
  const frozenGlobal = unwrap(vm, vm.evalCode("Object.freeze(globalThis)"));
  frozenGlobal.dispose();
}

async function compile(request) {
  if (!request || !Array.isArray(request.sources) ||
    request.sources.length < 1 || request.sources.length > MAX_SEQUENCE_SOURCES ||
    !Number.isSafeInteger(request.mutationOrdinalOffset ?? 0) ||
    (request.mutationOrdinalOffset ?? 0) < 0 ||
    (request.mutationOrdinalOffset ?? 0) + request.sources.length > 64) {
    throw new Error("A mutation sequence must contain 1–8 sources.");
  }
  const { getQuickJS } = await import("quickjs-emscripten");
  const module = await getQuickJS();
  const runtime = module.newRuntime();
  // Charge this worker's CPU, not time descheduled behind other CI/server jobs.
  // The pool separately caps elapsed time, including a stuck native/VM call.
  const deadline = Date.now() + 2000;
  parentPort.postMessage({ ready: true });
  runtime.setMemoryLimit(VM_MEMORY_BYTES);
  runtime.setMaxStackSize(VM_STACK_BYTES);
  runtime.setInterruptHandler(() => {
    return Date.now() > deadline;
  });
  runtime.setModuleLoader(() => { throw new Error("Mutation imports are disabled."); });
  const vm = runtime.newContext();
  const handles = [];
  try {
    const serializer = unwrap(vm, vm.evalCode(SERIALIZER_SOURCE));
    const freezer = unwrap(vm, vm.evalCode(FREEZER_SOURCE));
    const json = vm.getProp(vm.global, "JSON");
    const parse = vm.getProp(json, "parse");
    const ownPropertyNames = unwrap(vm, vm.evalCode("Object.getOwnPropertyNames"));
    handles.push(serializer, freezer, json, parse, ownPropertyNames);
    const helper = unwrap(vm, vm.evalCode(request.amountHelper));
    helper.dispose();
    const amount = unwrap(vm, vm.evalCode("MutationAmounts.balanceAmount"));
    handles.push(amount);
    disableAmbientApis(vm);
    const data = guestValue(vm, parse, request.base);
    handles.push(data);
    const intermediate = [];
    const metadata = [];
    for (let ordinal = 0; ordinal < request.sources.length; ordinal++) {
      const source = normalizeMutationSource(request.sources[ordinal]);
      const exports = unwrap(vm, vm.evalCode(source.source, `mutation-${ordinal}.js`, { type: "module" }));
      try {
        if (vm.getPromiseState(exports).notAPromise !== true || runtime.hasPendingJob()) {
          throw new Error("Async mutation modules are not supported.");
        }
        // SDK 0.32.0's host enumeration retains a WASM output buffer that can
        // detach when a previous full snapshot grows memory. Enumerate through
        // the retained guest intrinsic so ordered multi-source plans stay safe.
        const names = unwrap(vm, vm.callFunction(ownPropertyNames, vm.undefined, exports));
        try {
          const exported = guestJson(vm, serializer, names).sort();
          if (exported.join("\0") !== "default\0metadata") {
            throw new Error("Mutation modules must export exactly metadata and default.");
          }
        } finally {
          names.dispose();
        }
        const metadataHandle = vm.getProp(exports, "metadata");
        const mutate = vm.getProp(exports, "default");
        try {
          const details = validateMutationMetadata(guestJson(vm, serializer, metadataHandle));
          if (vm.typeof(mutate) !== "function") throw new Error("Default export must be mutate(data, context).");
          const context = guestValue(vm, parse, {
            apiVersion: 1,
            baseRevisionHash: request.baseRevisionHash,
            formulaAbiVersion: request.formulaAbiVersion,
            consumerAbiVersion: request.consumerAbiVersion,
            mutationOrdinal: (request.mutationOrdinalOffset ?? 0) + ordinal,
          });
          vm.setProp(context, "amount", amount);
          try {
            const frozen = unwrap(vm, vm.callFunction(freezer, vm.undefined, context));
            frozen.dispose();
            const returned = unwrap(vm, vm.callFunction(mutate, vm.undefined, data, context));
            try {
              if (vm.typeof(returned) !== "undefined" || runtime.hasPendingJob()) {
                throw new Error("Mutation must be synchronous and return undefined.");
              }
            } finally {
              returned.dispose();
            }
          } finally {
            context.dispose();
          }
          metadata.push({ ...details, sourceHash: source.sourceHash });
          intermediate.push(guestJson(vm, serializer, data));
        } finally {
          metadataHandle.dispose();
          mutate.dispose();
        }
      } finally {
        exports.dispose();
      }
    }
    return { metadata, intermediate };
  } finally {
    for (const handle of handles.reverse()) handle.dispose();
    vm.dispose();
    runtime.dispose();
  }
}

try {
  parentPort.postMessage({ ok: true, result: await compile(workerData) });
} catch (error) {
  parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
}
