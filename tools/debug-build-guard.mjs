// Check emitted modules as well as the runtime gate: a release must not ship the console.
export function cheatConsoleGuard() {
  let enabled = false;
  return {
    name: 'production-cheat-console',
    apply: 'build',
    configResolved(config) {
      enabled = config.env.DEV || config.env.VITE_DEBUG === 'true';
    },
    generateBundle(_options, bundle) {
      if (enabled) return;
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        for (const id of output.moduleIds) {
          if (/\/src\/debug\/(?:attachConsole|attachRescueConsole|attachRescueDebug|ConsolePanel|CheatCommandRegistry|LevelCheats|CompleteCheatCommand|ConsentCheatCommand|ConsentStatus)\.ts(?:\?|$)/.test(id.replaceAll('\\', '/')))
            this.error('Cheat console included in a non-debug build: ' + id);
        }
      }
    },
  };
}
