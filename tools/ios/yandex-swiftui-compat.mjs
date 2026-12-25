import { createHash } from 'node:crypto';
import { chmodSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import sdkCompatibility from './swiftui-compat-sdks.json' with { type: 'json' };

// Several prebuilt ad SDKs autolink SwiftUICore even when targeting iOS 15.
// Route their requests through the public SwiftUI umbrella. Compiler flags
// cannot change the autolinks already compiled into these vendor archives.
// Only touch Xcode's processed build product, never the signed XCFramework in
// SwiftPM's artifact cache. Review these fingerprints when upgrading the SDK.
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Preserve every archive/member offset and load-command size. In particular,
// symbol tables, relocations, machine code and unrelated autolinks stay intact.
export function rewriteSwiftUICoreAutolinks(source) {
  const result = Buffer.from(source);
  let count = 0;
  function visit(bytes, depth = 0) {
    if (depth > 2) throw Error('Unexpected nested SDK archive');
    if (bytes.length < 8) throw Error('Truncated SDK archive');
    if (bytes.readUInt32BE(0) === 0xcafebabe) {
      const slices = bytes.readUInt32BE(4);
      if (slices < 1 || slices > 2 || 8 + slices * 20 > bytes.length) throw Error('Invalid SDK universal archive');
      for (let i = 0; i < slices; i++) {
        const offset = bytes.readUInt32BE(8 + i * 20 + 8);
        const size = bytes.readUInt32BE(8 + i * 20 + 12);
        if (offset < 8 + slices * 20 || offset + size > bytes.length) throw Error('Invalid SDK archive slice');
        visit(bytes.subarray(offset, offset + size), depth + 1);
      }
      return;
    }
    if (bytes.toString('ascii', 0, 8) !== '!<arch>\n') throw Error('Expected a static SDK archive');
    for (let offset = 8; offset < bytes.length;) {
      const header = bytes.subarray(offset, offset + 60);
      const sizeText = header.toString('ascii', 48, 58).trim();
      if (header.length !== 60 || header.toString('ascii', 58) !== '`\n' || !/^\d+$/.test(sizeText))
        throw Error('Invalid SDK archive member');
      const size = Number(sizeText);
      const name = header.toString('ascii', 0, 16).trim();
      const nameSize = name.startsWith('#1/') ? Number(name.slice(3)) : 0;
      if (!Number.isInteger(nameSize) || nameSize < 0 || nameSize > size || offset + 60 + size > bytes.length)
        throw Error('Truncated SDK archive member');
      const object = bytes.subarray(offset + 60 + nameSize, offset + 60 + size);
      // Archive index members are not Mach-O objects.
      if (object.length >= 4 && object.readUInt32LE(0) === 0xfeedfacf) {
        if (object.length < 32 || object.readUInt32LE(12) !== 1) throw Error('Expected a relocatable SDK object');
        const end = 32 + object.readUInt32LE(20);
        if (end > object.length) throw Error('Truncated SDK load commands');
        let position = 32;
        for (let i = 0; i < object.readUInt32LE(16); i++) {
          if (position + 8 > end) throw Error('Missing SDK load command');
          const cmd = object.readUInt32LE(position);
          const size = object.readUInt32LE(position + 4);
          if (size < 8 || size % 8 || position + size > end) throw Error('Invalid SDK load command size');
          if (cmd === 0x2d) { // LC_LINKER_OPTION
            if (size < 16) throw Error('Truncated SDK autolink command');
            const strings = [];
            let cursor = position + 12;
            for (let j = 0; j < object.readUInt32LE(position + 8); j++) {
              const terminator = object.indexOf(0, cursor);
              if (terminator < cursor || terminator >= position + size) throw Error('Invalid SDK autolink strings');
              strings.push(object.toString('utf8', cursor, terminator));
              cursor = terminator + 1;
            }
            if (strings.includes('SwiftUICore')) {
              if (strings.length !== 2 || strings[0] !== '-framework' || strings[1] !== 'SwiftUICore')
                throw Error('Unexpected SDK SwiftUICore autolink');
              object.fill(0, position + 12, position + size);
              object.write('-framework\0SwiftUI\0', position + 12, 'utf8');
              count++;
            }
          }
          position += size;
        }
        if (position !== end) throw Error('Invalid SDK load command length');
      }
      offset += 60 + size + size % 2;
    }
  }
  visit(result);
  return { bytes: result, count };
}

export function prepareYandexSwiftUI(productsDirectory) {
  prepareFrameworkSwiftUI(productsDirectory, sdkCompatibility.find(sdk => sdk.framework === 'YandexMobileAds'));
}

function prepareFrameworkSwiftUI(productsDirectory, { framework, version, fingerprints }) {
  const products = realpathSync(productsDirectory);
  const binary = realpathSync(join(products, `${framework}.framework`, framework));
  if (!binary.startsWith(products + sep)) throw Error(`${framework} build product must not point outside the build products directory`);
  const source = readFileSync(binary);
  const hash = digest(source);
  if (fingerprints.some(entry => entry.patched === hash)) return;
  const expected = fingerprints.find(entry => entry.original === hash);
  if (!expected) throw Error(`${framework} binary differs from SDK ${version} (SHA-256 ${hash}); review the SwiftUI compatibility patch before upgrading`);
  const { bytes, count } = rewriteSwiftUICoreAutolinks(source);
  if (count !== expected.count || digest(bytes) !== expected.patched) throw Error(`Unexpected ${framework} SwiftUI patch result`);
  // Chartboost ships its binary with mode 0555, which Xcode preserves when
  // copying it. Grant owner write access only after verifying the build copy,
  // then restore its original permissions even if writing fails.
  const mode = statSync(binary).mode & 0o7777;
  const needsOwnerWrite = (mode & 0o200) === 0;
  if (needsOwnerWrite) chmodSync(binary, mode | 0o200);
  try {
    writeFileSync(binary, bytes);
  } finally {
    if (needsOwnerWrite) chmodSync(binary, mode);
  }
  console.log(`Routed ${count} ${framework} ${version} SwiftUICore autolinks through SwiftUI.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw Error('Usage: node yandex-swiftui-compat.mjs <BUILT_PRODUCTS_DIR>');
  for (const sdk of sdkCompatibility) prepareFrameworkSwiftUI(process.argv[2], sdk);
}
