import BigNumber from "./LteBigNumber";
import jsep from "jsep";

type AstNode = { type: string; [key: string]: unknown };
type SupportedFunction = "abs" | "ceil" | "floor" | "max" | "min" | "pow" | "round";
type Operation =
  | { kind: "literal"; value: BigNumber }
  | { kind: "variable"; name: string }
  | { kind: "unary"; operator: "+" | "-" }
  | { kind: "binary"; operator: "+" | "-" | "*" | "/" | "^" }
  | { kind: "function"; name: SupportedFunction; arity: number };

export type RawhideVariables = Readonly<Record<string, BigNumber.Value>>;

jsep.addBinaryOp("^", 11, true);

export class CompiledRawhideExpression {
  readonly variableNames: readonly string[];
  private readonly stack: BigNumber[];

  constructor(
    readonly key: string,
    readonly source: string,
    private readonly operations: readonly Operation[],
    variables: ReadonlySet<string>,
    stackSize: number,
  ) {
    this.variableNames = [...variables].sort();
    this.stack = new Array<BigNumber>(Math.max(1, stackSize));
  }

  evaluate(variables: RawhideVariables = {}): BigNumber {
    let top = 0;

    for (const operation of this.operations) {
      switch (operation.kind) {
        case "literal":
          this.stack[top] = operation.value;
          top += 1;
          break;
        case "variable": {
          const value = variables[operation.name];
          if (value === undefined) {
            throw new Error(`Rawhide '${this.key}' is missing variable '${operation.name}'.`);
          }
          this.stack[top] = value instanceof BigNumber ? value : new BigNumber(value);
          top += 1;
          break;
        }
        case "unary":
          if (operation.operator === "-") this.stack[top - 1] = this.stack[top - 1].negated();
          break;
        case "binary": {
          const right = this.stack[top - 1];
          const left = this.stack[top - 2];
          top -= 1;
          this.stack[top - 1] = evaluateBinary(operation.operator, left, right, this.key);
          break;
        }
        case "function":
          top = evaluateFunction(operation.name, operation.arity, this.stack, top, this.key);
          break;
      }
    }

    if (top !== 1) throw new Error(`Rawhide '${this.key}' produced an invalid stack.`);
    return this.stack[0];
  }
}

export function compileRawhide(key: string, source: string): CompiledRawhideExpression {
  if (!source.trim()) throw new Error(`Rawhide '${key}' is empty.`);

  let root: AstNode;
  try {
    root = jsep(source) as AstNode;
  } catch (error) {
    throw new Error(`Rawhide '${key}' could not parse '${source}'.`, { cause: error });
  }

  const operations: Operation[] = [];
  const variables = new Set<string>();
  compileNode(root, key, operations, variables);
  return new CompiledRawhideExpression(
    key,
    source,
    operations,
    variables,
    requiredStackSize(operations),
  );
}

function compileNode(
  node: AstNode,
  key: string,
  operations: Operation[],
  variables: Set<string>,
): void {
  switch (node.type) {
    case "Literal": {
      const value = node.value;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`Rawhide '${key}' contains a non-finite literal.`);
      }
      operations.push({ kind: "literal", value: new BigNumber(value) });
      return;
    }
    case "Identifier": {
      const name = node.name;
      if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        throw new Error(`Rawhide '${key}' contains an invalid variable.`);
      }
      variables.add(name);
      operations.push({ kind: "variable", name });
      return;
    }
    case "UnaryExpression": {
      const operator = node.operator;
      if (operator !== "+" && operator !== "-") {
        throw new Error(`Rawhide '${key}' uses unsupported unary '${String(operator)}'.`);
      }
      compileNode(astAt(node.argument, key), key, operations, variables);
      operations.push({ kind: "unary", operator });
      return;
    }
    case "BinaryExpression": {
      const operator = node.operator;
      if (operator !== "+" && operator !== "-" && operator !== "*" && operator !== "/" && operator !== "^") {
        throw new Error(`Rawhide '${key}' uses unsupported operator '${String(operator)}'.`);
      }
      compileNode(astAt(node.left, key), key, operations, variables);
      compileNode(astAt(node.right, key), key, operations, variables);
      operations.push({ kind: "binary", operator });
      return;
    }
    case "CallExpression": {
      const callee = astAt(node.callee, key);
      if (callee.type !== "Identifier" || typeof callee.name !== "string") {
        throw new Error(`Rawhide '${key}' contains unsupported function syntax.`);
      }
      const name = callee.name as SupportedFunction;
      if (!isSupportedFunction(name)) {
        throw new Error(`Rawhide '${key}' calls unsupported function '${callee.name}'.`);
      }
      const args = node.arguments;
      if (!Array.isArray(args) || !validArity(name, args.length)) {
        throw new Error(`Rawhide '${key}' calls '${name}' with invalid arity.`);
      }
      for (const argument of args) compileNode(astAt(argument, key), key, operations, variables);
      operations.push({ kind: "function", name, arity: args.length });
      return;
    }
    default:
      throw new Error(`Rawhide '${key}' contains unsupported syntax '${node.type}'.`);
  }
}

function evaluateBinary(
  operator: "+" | "-" | "*" | "/" | "^",
  left: BigNumber,
  right: BigNumber,
  key: string,
): BigNumber {
  switch (operator) {
    case "+": return left.plus(right);
    case "-": return left.minus(right);
    case "*": return left.multipliedBy(right);
    case "/":
      if (right.isZero()) throw new Error(`Rawhide '${key}' divided by zero.`);
      return left.dividedBy(right);
    case "^": {
      const exponent = right.toNumber();
      if (!Number.isSafeInteger(exponent)) {
        throw new Error(`Rawhide '${key}' requires an integer exponent.`);
      }
      return left.exponentiatedBy(exponent);
    }
  }
}

function evaluateFunction(
  name: SupportedFunction,
  arity: number,
  stack: BigNumber[],
  top: number,
  key: string,
): number {
  const start = top - arity;
  if (start < 0) throw new Error(`Rawhide '${key}' produced an invalid function stack.`);

  let value = stack[start];
  switch (name) {
    case "abs": value = value.absoluteValue(); break;
    case "ceil": value = value.integerValue(BigNumber.ROUND_CEIL); break;
    case "floor": value = value.integerValue(BigNumber.ROUND_FLOOR); break;
    case "round": value = value.integerValue(BigNumber.ROUND_HALF_UP); break;
    case "pow": {
      const exponent = stack[start + 1].toNumber();
      if (!Number.isSafeInteger(exponent)) throw new Error(`Rawhide '${key}' requires an integer exponent.`);
      value = value.exponentiatedBy(exponent);
      break;
    }
    case "min":
      for (let index = start + 1; index < top; index += 1) if (stack[index].isLessThan(value)) value = stack[index];
      break;
    case "max":
      for (let index = start + 1; index < top; index += 1) if (stack[index].isGreaterThan(value)) value = stack[index];
      break;
  }
  stack[start] = value;
  return start + 1;
}

function requiredStackSize(operations: readonly Operation[]): number {
  let depth = 0;
  let maximum = 0;
  for (const operation of operations) {
    if (operation.kind === "literal" || operation.kind === "variable") depth += 1;
    else if (operation.kind === "binary") depth -= 1;
    else if (operation.kind === "function") depth -= operation.arity - 1;
    maximum = Math.max(maximum, depth);
  }
  return maximum;
}

function astAt(value: unknown, key: string): AstNode {
  if (!value || typeof value !== "object" || Array.isArray(value) || typeof (value as AstNode).type !== "string") {
    throw new Error(`Rawhide '${key}' contains a malformed node.`);
  }
  return value as AstNode;
}

function isSupportedFunction(value: string): value is SupportedFunction {
  return value === "abs" || value === "ceil" || value === "floor" || value === "max" || value === "min" || value === "pow" || value === "round";
}

function validArity(name: SupportedFunction, arity: number): boolean {
  if (name === "min" || name === "max") return arity >= 1;
  if (name === "pow") return arity === 2;
  return arity === 1;
}
