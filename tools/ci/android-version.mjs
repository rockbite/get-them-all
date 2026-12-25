export const MAX_ANDROID_CODE = 2_100_000_000;

export function androidVersionCode(value) {
  if (!/^[1-9]\d*$/.test(String(value ?? "")))
    throw new Error(
      "ANDROID_VERSION_CODE must be a positive integer allocated by the version service",
    );
  const code = Number(value);
  if (!Number.isSafeInteger(code) || code > MAX_ANDROID_CODE)
    throw new Error("ANDROID_VERSION_CODE exceeds Android's supported range");
  return code;
}

export function resolveAndroidVersionCode(version, env = process.env) {
  if (env.ANDROID_VERSION_CODE !== undefined)
    return androidVersionCode(env.ANDROID_VERSION_CODE);
  if (env.CI || env.GITHUB_ACTIONS)
    throw new Error(
      "ANDROID_VERSION_CODE is required in CI; local fallback is disabled",
    );
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw new Error("Invalid client version");
  const [major, minor, patch] = version.split(".").map(Number);
  if (minor > 999 || patch > 999) throw new Error("Invalid client version");
  // Only offline local builds retain the legacy code. Never distribute these after cutover.
  return androidVersionCode(
    Math.max(1, major * 1_000_000 + minor * 1_000 + patch),
  );
}
