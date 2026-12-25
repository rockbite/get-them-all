import type { CheatCommand, CheatCommandContext } from "./CheatCommand";

export class CheatCommandRegistry {
  private readonly commands: CheatCommand[] = [];
  private readonly byName = new Map<string, CheatCommand>();

  register(command: CheatCommand): void {
    for (const name of [command.name, ...(command.aliases ?? [])]) {
      if (this.byName.has(name)) throw new Error(`Duplicate cheat command: ${name}`);
      this.byName.set(name, command);
    }
    this.commands.push(command);
  }

  get(name: string): CheatCommand | undefined {
    return this.byName.get(name.toLowerCase());
  }

  list(): readonly CheatCommand[] {
    return this.commands;
  }

  execute(name: string, args: readonly string[], context: CheatCommandContext): void {
    const command = this.get(name);
    if (command) command.execute(args, context);
    else context.print(`Unknown command: ${name}. Type help for commands.`, "error");
  }
}
