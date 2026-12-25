import type { CheatCommand, CheatCommandContext } from "./CheatCommand";

export class FpsCheatCommand implements CheatCommand {
  readonly name = "fps";
  readonly args = "";
  readonly help = "Toggle FPS, frame time, world draw calls, triangle count, and live walker count.";
  readonly button = { label: "FPS" };

  execute(_args: readonly string[], context: CheatCommandContext): void {
    context.print(context.toggleFpsOverlay() ? "FPS display on." : "FPS display off.");
  }
}
