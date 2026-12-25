import type { CheatCommand, CheatCommandContext } from "./CheatCommand";
import type { CheatCommandRegistry } from "./CheatCommandRegistry";

export class HelpCheatCommand implements CheatCommand {
  readonly name = "help";
  readonly args = "[command]";
  readonly help = "List cheat commands, their args, and their help text.";

  readonly button = { label: "Help" };
  private readonly registry: CheatCommandRegistry;

  constructor(registry: CheatCommandRegistry) {
    this.registry = registry;
  }

  execute(args: readonly string[], context: CheatCommandContext): void {
    const requestedName = args[0];

    if (requestedName) {
      const command = this.registry.get(requestedName);
      if (!command) {
        context.print(`Unknown command: ${requestedName}`, "error");
        return;
      }
      printCommandHelp(command, context);
      return;
    }

    context.print("Commands:");
    for (const command of this.registry.list()) {
      printCommandHelp(command, context);
    }
  }
}

function printCommandHelp(
  command: CheatCommand,
  context: CheatCommandContext,
): void {
  const args = command.args ? ` ${command.args}` : "";
  const aliases = command.aliases?.length
    ? ` aliases: ${command.aliases.join(", ")}`
    : "";

  context.print(`  ${command.name}${args} - ${command.help}${aliases}`);
}
