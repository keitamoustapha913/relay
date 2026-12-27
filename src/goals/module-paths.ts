import { parse, type Node } from "acorn";

// Trace only top-level Node calls to an immutable literal in the same
// program. No evaluation, module resolution or filesystem access here.
export function constantModules(body: string) {
  if (body.length > 1600) return;
  try {
    const tree = parse(body, { ecmaVersion: "latest", sourceType: "script" });
    const paths = new Map<string, { path: string; end: number }>();
    const allowed = new Set<Node>();
    const found = new Set<string>();
    const names = new Set<string>();
    for (const statement of tree.body) {
      if (
        statement.type !== "VariableDeclaration" ||
        statement.kind !== "const"
      )
        continue;
      for (const { id, init } of statement.declarations) {
        if (
          id.type !== "Identifier" ||
          init?.type !== "Literal" ||
          typeof init.value !== "string" ||
          !/^\.\/[\w-]+(?:\/[\w-]+)*\.[cm]?js$/.test(init.value) ||
          init.raw?.slice(1, -1) !== init.value
        )
          continue;
        paths.set(id.name, { path: init.value, end: init.end });
        allowed.add(id);
      }
    }
    if (!paths.size) return;
    const identifiers: (Node & { name: string })[] = [];
    function visit(node: Node, nested = false) {
      const current = node as import("acorn").AnyNode;
      if (
        current.type === "WithStatement" ||
        current.type === "ImportExpression"
      )
        throw Error();
      if (current.type === "Identifier") {
        identifiers.push(current);
        if (current.name === "eval") throw Error();
      }
      if (
        current.type === "MemberExpression" &&
        !current.computed &&
        current.object.type === "Identifier" &&
        current.object.name === "require" &&
        current.property.type === "Identifier" &&
        current.property.name === "cache" &&
        body.slice(current.start, current.end) === "require.cache"
      )
        allowed.add(current.object);
      if (current.type === "CallExpression") {
        const fn = current.callee;
        const loader =
          fn.type === "Identifier" && fn.name === "require"
            ? fn
            : fn.type === "MemberExpression" &&
                fn.object.type === "Identifier" &&
                body.slice(fn.start, fn.end) === "require.resolve"
              ? fn.object
              : undefined;
        if (loader) {
          if (nested || current.optional || current.arguments.length !== 1)
            throw Error();
          allowed.add(loader);
          const arg = current.arguments[0];
          if (arg.type === "Identifier") {
            const binding = paths.get(arg.name);
            if (!binding || binding.end >= arg.start) throw Error();
            allowed.add(arg);
            names.add(arg.name);
            found.add(binding.path);
          } else if (
            arg.type !== "Literal" ||
            typeof arg.value !== "string" ||
            !/^node:[\w/-]+$/.test(arg.value)
          )
            throw Error();
        }
      }
      const inner =
        nested || /Function|Class|BlockStatement|CatchClause/.test(node.type);
      for (const field of Object.values(node)) {
        for (const child of Array.isArray(field) ? field : [field])
          if (
            child &&
            typeof child === "object" &&
            typeof child.type === "string"
          )
            visit(child, inner);
      }
    }
    visit(tree);
    if (
      !found.size ||
      identifiers.some(
        (id) =>
          (id.name === "require" || names.has(id.name)) && !allowed.has(id),
      )
    )
      return;
    return [...found];
  } catch {
    return;
  }
}
