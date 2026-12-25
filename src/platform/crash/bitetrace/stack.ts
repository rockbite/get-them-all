// Vendored Rockbite BiteTrace browser SDK 0.1.0 (first-party, not on npm); same source as the other Rockbite games.
import type {StackFrame} from "./contracts";

const V8_FRAME =
  /^\s*at\s+(?:(?<fn>.*?)\s+\()?(?<file>(?:https?|file|webpack|capacitor|ionic|app):\/\/.*?|\/.*?|[A-Za-z]:\\.*?):(?<line>\d+):(?<column>\d+)\)?$/;
const SAFARI_FRAME =
  /^(?<fn>.*?)@(?<file>(?:https?|file|capacitor|ionic|app):\/\/.*?|\/.*?):(?<line>\d+):(?<column>\d+)$/;

export function parseStack(stack?: string): StackFrame[] {
  if (!stack) return [];

  return stack
    .split("\n")
    .map((line): StackFrame | null => {
      const match = V8_FRAME.exec(line) ?? SAFARI_FRAME.exec(line.trim());
      if (!match?.groups) return null;

      const filename = match.groups.file;
      return {
        filename,
        function: match.groups.fn || "<anonymous>",
        lineno: Number(match.groups.line),
        colno: Number(match.groups.column),
        in_app:
          filename !== undefined &&
          !filename.includes("/node_modules/") &&
          !filename.startsWith("node:"),
      };
    })
    .filter((frame): frame is StackFrame => frame !== null);
}
