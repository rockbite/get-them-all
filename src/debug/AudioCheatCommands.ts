import type { CheatCommandRegistry } from './CheatCommandRegistry';

export type AudioTool = 'audio' | 'wheel' | 'mixer' | 'music' | 'master' | 'rotation' | 'voices' | 'vehicles' | 'godzilla';
const tools: { name: Exclude<AudioTool, 'audio'>; label: string; help: string; aliases?: string[] }[] = [
  { name: 'wheel', aliases: ['synth'], label: 'Wheel', help: 'Tune and audition the wheel tick.' },
  { name: 'mixer', label: 'Mixer', help: 'Audition and adjust game sound cues.' },
  { name: 'music', label: 'Music', help: 'Edit music blocks and preview soundtrack intensity.' },
  { name: 'master', aliases: ['meter'], label: 'Master / Meter', help: 'Monitor the master mix and tune its limiter.' },
  { name: 'rotation', label: 'Door Rotation', help: 'Tune continuous door rotation noise and tone.' },
  { name: 'voices', label: 'Crowd Voices', help: 'Design and tune crowd shouts and fall grunts.' },
  { name: 'godzilla', label: 'Godzilla', help: 'Tune and audition Monster Evacuation sounds.' },
  { name: 'vehicles', label: 'Vehicles', help: 'Tune vehicle engines, doors and visit-cycle previews.' },
];

export function registerAudioCheats(registry: CheatCommandRegistry, open: (tool: AudioTool) => void) {
  registry.register({
    name: 'audio', args: '', help: 'Open all audio authoring tools.', button: { label: 'Audio' },
    execute(args, context) {
      if (args.length) { context.print('Use audio.', 'error'); return; }
      open('audio');
    },
  });
  for (const tool of tools) registry.register({
    name: tool.name, aliases: tool.aliases, args: '', help: tool.help, button: { label: tool.label, category: 'audio' },
    execute(args, context) {
      if (args.length) { context.print('Use ' + tool.name + '.', 'error'); return; }
      open(tool.name);
    },
  });
}
