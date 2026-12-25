import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectDirectory = fileURLToPath(new URL('../../ios/App/', import.meta.url));
const setupScript = fileURLToPath(new URL('../../ios/App/AppLovinQualityServiceSetup-ios.rb', import.meta.url));
const qualityVersion = '7.12.9';

// The supplied vendor installer adds the framework, linker settings and instrumentation phases.
// Run before Xcode loads the project, for both local syncs and CI archives. Do not add a second
// AppLovin SDK dependency or initialize MAX here; the runtime privacy gate still owns startup.
export function prepareAppLovinQualityIos() {
  if (process.platform !== 'darwin') {
    console.info('[ios] App Quality setup requires macOS; run npm run ios:sync on the build Mac.');
    return;
  }
  console.info(`[ios] Installing AQ AppLovin App Quality ${qualityVersion} for the App target.`);
  execFileSync('ruby', [setupScript, 'nofetch', 'install', '-targetname', 'App', '-version', qualityVersion], {
    cwd: projectDirectory,
    stdio: 'inherit',
  });
}
