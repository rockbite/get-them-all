import type { CheatCommand, CheatCommandContext } from "./CheatCommand";

export class ResetSaveCheatCommand implements CheatCommand {
  readonly name = "reset";
  readonly aliases = ["reset_save"];
  readonly args = "";
  readonly help = "Clear this game's save and restart.";
  readonly button = { label: "Reset" };

  execute(_args: readonly string[], context: CheatCommandContext): void {
    context.resetSave();
  }
}
