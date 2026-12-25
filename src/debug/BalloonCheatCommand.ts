import type { CheatCommand, CheatCommandContext } from "./CheatCommand";

export class BalloonCheatCommand implements CheatCommand {
  readonly name = "balloon";
  readonly aliases = ["baloon"];
  readonly args = "";
  readonly help = "Launch a Balloon offer at the current gate’s reward.";
  readonly button = { label: "Balloon offer" };

  constructor(private readonly launch: () => void) {}

  execute(_args: readonly string[], context: CheatCommandContext): void {
    this.launch();
    context.print("Balloon offer incoming.");
  }
}
