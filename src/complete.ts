import {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
  ifNotIn,
  snippetCompletion as snip
} from "@codemirror/autocomplete"
import {syntaxTree} from "@codemirror/language"
import {Text} from "@codemirror/state"
import {NodeWeakMap, SyntaxNode} from "@lezer/common"
import {onlyAtCursor} from "./typed-word"

/// Snippets for the constructs people write most often in R.
export const snippets: readonly Completion[] = [
  snip("${name} <- function(${params}) {\n\t${}\n}", {
    label: "function",
    detail: "definition",
    type: "keyword"
  }),
  snip("\\(${x}) ${}", {
    label: "\\",
    detail: "lambda",
    type: "keyword"
  }),
  snip("if (${condition}) {\n\t${}\n}", {
    label: "if",
    detail: "block",
    type: "keyword"
  }),
  snip("if (${condition}) {\n\t${}\n} else {\n\t\n}", {
    label: "if",
    detail: "/ else block",
    type: "keyword"
  }),
  snip("for (${i} in ${seq_along(x)}) {\n\t${}\n}", {
    label: "for",
    detail: "loop",
    type: "keyword"
  }),
  snip("while (${condition}) {\n\t${}\n}", {
    label: "while",
    detail: "loop",
    type: "keyword"
  }),
  snip("repeat {\n\t${}\n\tif (${condition}) break\n}", {
    label: "repeat",
    detail: "loop",
    type: "keyword"
  }),
  snip("switch(${x},\n\t${name} = ${value},\n\t${default}\n)", {
    label: "switch",
    detail: "by value",
    type: "keyword"
  }),
  snip("tryCatch({\n\t${}\n}, error = function(e) {\n\t\n})", {
    label: "tryCatch",
    detail: "handle errors",
    type: "keyword"
  })
]

// R scopes names by function. A name assigned anywhere in a function body,
// inside an `if` or a loop as well, can be read anywhere in that body. A name
// assigned at the top of the file can be read everywhere.
const ScopeNodes = new Set(["Program", "FunctionDefinition"])

const nameNodes = new Set(["Identifier", "BacktickName", "Dots"])

type Def = (node: SyntaxNode, type: string) => void

// The name an assignment gives a value is the whole of its target. A target
// such as `names(x)`, `x[1]` or `x$a` changes a value that already has a name,
// so it declares nothing.
function assignedName(assignment: SyntaxNode): SyntaxNode | null {
  const target = assignment.getChild("AssignTarget")
  const name = target?.firstChild
  if (!name || name.nextSibling) return null
  return nameNodes.has(name.name) || name.name == "String" ? name : null
}

function isSuperAssign(assignment: SyntaxNode, doc: Text) {
  const op = assignment.getChild("LeftAssignOp")
  return op ? doc.sliceString(op.from, op.to) == "<<-" : false
}

function isFunctionValue(assignment: SyntaxNode) {
  const target = assignment.getChild("AssignTarget")
  for (let ch = assignment.firstChild; ch; ch = ch.nextSibling)
    if (ch != target && ch.name == "FunctionDefinition") return true
  return false
}

// Each walk reads one scope and reports the names it declares. A "function"
// walk reads a function body and stays out of nested functions, because their
// names are their own. A "file" walk reads the top of the file. `<<-` assigns
// into the global scope, so inside a function it counts for the file, and a
// "super" walk goes through nested functions looking only for it.
type Mode = "function" | "file" | "super"

function walk(node: SyntaxNode, doc: Text, def: Def, mode: Mode) {
  for (let ch = node.firstChild; ch; ch = ch.nextSibling) {
    if (ch.name == "ParamList") continue
    if (ch.name == "Assignment") {
      const name = assignedName(ch)
      const counts = isSuperAssign(ch, doc) ? mode != "function" : mode != "super"
      if (name && counts) def(name, isFunctionValue(ch) ? "function" : "variable")
    } else if (ch.name == "ForExpression" && mode != "super") {
      const variable = ch.getChild("Identifier") || ch.getChild("BacktickName")
      if (variable) def(variable, "variable")
    }
    if (ch.name == "FunctionDefinition") {
      if (mode != "function") walk(ch, doc, def, "super")
    } else {
      walk(ch, doc, def, mode)
    }
  }
}

function functionScope(node: SyntaxNode, doc: Text, def: Def) {
  const params = node.getChild("ParamList")
  if (params)
    for (const param of params.getChildren("Param")) {
      const name = param.getChild("ParamName")?.firstChild
      if (name) def(name, "variable")
    }
  walk(node, doc, def, "function")
}

const cache = new NodeWeakMap<readonly Completion[]>()

function nameText(node: SyntaxNode, doc: Text) {
  const text = doc.sliceString(node.from, node.to)
  return node.name == "String" ? text.slice(1, -1) : text
}

function scopeNames(node: SyntaxNode, doc: Text): readonly Completion[] {
  const cached = cache.get(node)
  if (cached) return cached
  const options: Completion[] = []
  const seen = new Set<string>()
  const def: Def = (name, type) => {
    const label = nameText(name, doc)
    if (!label || seen.has(label)) return
    seen.add(label)
    options.push({label, type})
  }
  if (node.name == "Program") {
    walk(node, doc, def, "file")
  } else {
    functionScope(node, doc, def)
  }
  cache.set(node, options)
  return options
}

// Completion makes no sense inside these, so neither source offers anything
// there.
const dontComplete = ["String", "RawString", "LineComment", "DocComment"]

// After `df$`, `obj@` or `pkg::` the name belongs to a column, a slot or a
// package, which this file cannot know. This reads the text, because the tree
// of a half typed `pkg::na` is not always a namespace yet.
const afterAccessor = /(::|\$|@)[\p{L}\w.]*$/u

/// Wraps a completion source so that it offers nothing inside strings,
/// comments, or after `$`, `@` and `::`.
export function outsideLiterals(source: CompletionSource): CompletionSource {
  const inner = ifNotIn(dontComplete, source)
  return context => (context.matchBefore(afterAccessor) ? null : inner(context))
}

const identifier = /^[\p{L}\w.]*$/u

/// Completes the names assigned in the file and the parameters of the
/// functions around the cursor.
export const localCompletionSource: CompletionSource = outsideLiterals(
  (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[\p{L}\w.]+$/u)
    if (!word && !context.explicit) return null
    const inner = syntaxTree(context.state).resolveInner(context.pos, -1)
    const options: Completion[] = []
    const seen = new Set<string>()
    for (let pos: SyntaxNode | null = inner; pos; pos = pos.parent) {
      if (!ScopeNodes.has(pos.name)) continue
      for (const option of scopeNames(pos, context.state.doc)) {
        if (seen.has(option.label) || onlyAtCursor(context, option.label)) continue
        seen.add(option.label)
        options.push(option)
      }
    }
    return {
      from: word ? word.from : context.pos,
      options,
      validFor: identifier
    }
  }
)
