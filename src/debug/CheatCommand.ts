export interface CheatCommandContext {
  print(message: string, tone?: "normal" | "error"): void;
  toggleFpsOverlay(): boolean;
  resetSave(): void;
}

export interface CheatCommand {
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly args: string;
  readonly help: string;
  readonly button?: { label: string; args?: readonly string[]; category?: 'audio' };
  execute(args: readonly string[], context: CheatCommandContext): void;
}
