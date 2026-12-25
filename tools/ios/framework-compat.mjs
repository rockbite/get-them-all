import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const swiftUICore = '/System/Library/Frameworks/SwiftUICore.framework/SwiftUICore';

// Prebuilt ad SDKs can autolink this iOS 18 framework into an app targeting iOS 15.
// Inspect the linked binaries, not just Xcode flags: a vendor setup step or an
// embedded framework can reintroduce the launch-time dependency.
export function assertFrameworkCompatibility(loadCommands, imports, minimumOS, binary) {
  if (!/^\d+(?:\.\d+){0,2}$/.test(minimumOS)) throw Error(`Invalid minimum iOS version: ${minimumOS}`);
  if (!/\bcmd LC_(?:BUILD_VERSION|VERSION_MIN_IPHONEOS)\b/.test(loadCommands))
    throw Error(`Missing iOS Mach-O load commands: ${binary}`);
  if (Number(minimumOS.split('.')[0]) >= 18) return;
  for (const command of loadCommands.split(/Load command \d+\s*/)) {
    if (command.includes(`name ${swiftUICore} (offset`) && !/\bcmd LC_LOAD_WEAK_DYLIB\b/.test(command))
      throw Error(`${binary} requires SwiftUICore, unavailable on iOS ${minimumOS}; fix the framework linkage before uploading`);
  }
  for (const line of imports.split('\n')) {
    if (line.includes('(from SwiftUICore)') && !/\bweak\b/.test(line))
      throw Error(`${binary} has a required SwiftUICore symbol on iOS ${minimumOS}: ${line.trim()}`);
  }
}

export function verifyArchivedFrameworks(app, minimumOS) {
  const binaries = [];
  const executable = bundle => execFileSync('plutil', ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', join(bundle, 'Info.plist')], { encoding: 'utf8' }).trim();
  function visit(directory) {
    if (directory.endsWith('.app') || directory.endsWith('.framework') || directory.endsWith('.appex'))
      binaries.push(join(directory, executable(directory)));
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile() && entry.name.endsWith('.dylib')) binaries.push(path);
    }
  }
  visit(app);
  for (const binary of binaries) {
    const options = { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 };
    const commands = execFileSync('otool', ['-arch', 'arm64', '-l', binary], options);
    const imports = execFileSync('nm', ['-arch', 'arm64', '-m', '-u', binary], options);
    try {
      assertFrameworkCompatibility(commands, imports, minimumOS, binary);
    } catch (error) {
      // Keep the actual dependency and symbol evidence in the CI log before the
      // job removes its archive, so a future SDK regression can be traced.
      console.error(`SwiftUICore dependency details for ${binary}:`);
      console.error(commands.split(/Load command \d+\s*/).filter(command => command.includes(swiftUICore)).join('\n'));
      console.error(imports.split('\n').filter(line => line.includes('(from SwiftUICore)')).join('\n'));
      throw error;
    }
  }
  console.log(`Verified iOS ${minimumOS} SwiftUICore compatibility in ${binaries.length} archived binaries.`);
}
