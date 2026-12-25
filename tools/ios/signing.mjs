import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes, X509Certificate } from 'node:crypto';
import plist from 'plist';
import { validateProfile } from './config.mjs';

const env = process.env;
const dir = env.IOS_STATE_DIR;
if (!dir || !env.RUNNER_TEMP || !dir.startsWith(env.RUNNER_TEMP + '/get-them-out-ios-')) throw Error('Job-local IOS_STATE_DIR is required');
const keychain = join(dir, 'signing.keychain-db');
const run = (command, args) => {
  // security failures can include command arguments. Never forward their error objects to logs.
  try { return execFileSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString(); }
  catch { throw Error(`${command} signing operation failed`); }
};
const searchKeychains = () => run('security', ['list-keychains', '-d', 'user'])
  .split('\n').map(line => line.trim()).filter(Boolean).map(line => JSON.parse(line));
if (process.argv[2] === 'cleanup') {
  if (existsSync(keychain)) {
    // Remove only our entry, preserving keychains added by other work during this job.
    const current = searchKeychains();
    if (current.includes(keychain)) run('security', ['list-keychains', '-d', 'user', '-s', ...current.filter(path => path !== keychain)]);
    run('security', ['delete-keychain', keychain]);
  }
  const receipt = join(dir, 'installed-profile.json');
  if (existsSync(receipt)) {
    const { path, contents } = JSON.parse(readFileSync(receipt));
    // Do not remove a profile another process has replaced since this job installed it.
    if (existsSync(path) && readFileSync(path).toString('base64') === contents) rmSync(path);
  }
  rmSync(dir, { recursive: true, force: true });
} else {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const name of ['APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD', 'APP_STORE_CONNECT_API_KEY_ID', 'APP_STORE_CONNECT_API_ISSUER_ID'])
    if (!env[name]) throw Error(`Missing ${name}`);
  const files = {
    'certificate.p12': 'APPLE_DISTRIBUTION_CERTIFICATE_BASE64',
    'profile.mobileprovision': 'APPLE_PROVISIONING_PROFILE_BASE64',
    'AuthKey.p8': 'APP_STORE_CONNECT_API_KEY_BASE64',
  };
  for (const [file, name] of Object.entries(files)) {
    if (!env[name]) throw Error(`Missing ${name}`);
    writeFileSync(join(dir, file), Buffer.from(env[name], 'base64'), { mode: 0o600 });
  }
  const password = randomBytes(32).toString('hex');
  run('security', ['create-keychain', '-p', password, keychain]);
  run('security', ['set-keychain-settings', '-lut', '21600', keychain]);
  run('security', ['unlock-keychain', '-p', password, keychain]);
  run('security', ['import', join(dir, 'certificate.p12'), '-k', keychain, '-P', env.APPLE_DISTRIBUTION_CERTIFICATE_PASSWORD, '-T', '/usr/bin/codesign', '-T', '/usr/bin/security']);
  run('security', ['set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', password, keychain]);
  // Xcode's signing discovery uses the search list even when codesign gets --keychain.
  const current = searchKeychains();
  if (!current.includes(keychain)) run('security', ['list-keychains', '-d', 'user', '-s', ...current, keychain]);
  const certificate = new X509Certificate(run('security', ['find-certificate', '-c', 'Apple Distribution', '-p', keychain]));
  if (!run('security', ['find-identity', '-v', '-p', 'codesigning', keychain]).includes(certificate.fingerprint.replaceAll(':', '')))
    throw Error('Distribution certificate has no usable private key');
  const profile = plist.parse(run('security', ['cms', '-D', '-i', join(dir, 'profile.mobileprovision')]));
  validateProfile(profile, env, certificate);
  if (!/^[A-Fa-f0-9-]+$/.test(profile.UUID)) throw Error('Invalid profile UUID');
  const profileDir = join(homedir(), 'Library/MobileDevice/Provisioning Profiles');
  mkdirSync(profileDir, { recursive: true });
  const path = join(profileDir, profile.UUID + '.mobileprovision');
  const contents = readFileSync(join(dir, 'profile.mobileprovision'));
  if (existsSync(path)) {
    if (!readFileSync(path).equals(contents)) throw Error('A different profile with the same UUID is already installed');
  } else {
    writeFileSync(join(dir, 'installed-profile.json'), JSON.stringify({ path, contents: contents.toString('base64') }), { mode: 0o600 });
    writeFileSync(path, contents, { mode: 0o600, flag: 'wx' });
  }
  appendFileSync(env.GITHUB_ENV, `IOS_KEYCHAIN_PATH=${keychain}\nIOS_PROVISIONING_PROFILE_SPECIFIER=${profile.UUID}\nIOS_SIGNING_CERTIFICATE=${certificate.fingerprint.replaceAll(':', '')}\nAPP_STORE_CONNECT_API_KEY_PATH=${join(dir, 'AuthKey.p8')}\n`);
  console.log('Validated and imported app-specific Apple distribution signing assets.');
}
