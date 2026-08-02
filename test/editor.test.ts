// The grammar tests prove the tree is right. These prove the things a tree is
// for: that the highlighter attaches tags to it, that the indenter knows where
// a body sits, and that a body folds. A styleTags entry naming a node that does
// not exist is the classic silent failure here, so it is worth a test that
// looks at the classes rather than at the tree.

import {test} from "node:test"
import assert from "node:assert"
import {r, rLanguage} from "../dist/index.js"
import {highlightTree, tagHighlighter, tags as t} from "@lezer/highlight"
import {EditorState} from "@codemirror/state"
import {getIndentation, foldable} from "@codemirror/language"

const probe = tagHighlighter([
  {tag: t.controlKeyword, class: "controlKeyword"},
  {tag: t.definitionKeyword, class: "definitionKeyword"},
  {tag: t.operatorKeyword, class: "operatorKeyword"},
  {tag: t.string, class: "string"},
  {tag: t.escape, class: "escape"},
  {tag: t.special(t.variableName), class: "dots"},
  {tag: t.number, class: "number"},
  {tag: t.integer, class: "number"},
  {tag: t.bool, class: "bool"},
  {tag: t.null, class: "null"},
  {tag: t.atom, class: "atom"},
  {tag: t.lineComment, class: "comment"},
  {tag: t.docComment, class: "docComment"},
  {tag: t.processingInstruction, class: "shebang"},
  {tag: t.definition(t.variableName), class: "definition"},
  {tag: t.function(t.variableName), class: "functionCall"},
  {tag: t.function(t.propertyName), class: "methodCall"},
  {tag: t.namespace, class: "namespace"},
  {tag: t.propertyName, class: "propertyName"},
  {tag: t.labelName, class: "labelName"},
  {tag: t.variableName, class: "variableName"},
  {tag: t.definitionOperator, class: "assign"},
  {tag: t.arithmeticOperator, class: "arithmetic"},
  {tag: t.compareOperator, class: "compare"},
  {tag: t.logicOperator, class: "logic"},
  {tag: t.controlOperator, class: "pipe"},
  {tag: t.derefOperator, class: "deref"},
  {tag: t.operator, class: "operator"}
])

function classesFor(code: string) {
  const tree = rLanguage.parser.parse(code)
  const found: Array<[string, string]> = []
  highlightTree(tree, probe, (from, to, classes) => found.push([code.slice(from, to), classes]))
  return found
}

function has(code: string, text: string, cls: string, nth = 0) {
  const found = classesFor(code)
  const hit = found.filter(([slice]) => slice === text)[nth]
  assert.ok(hit, `nothing highlighted for ${JSON.stringify(text)} in ${JSON.stringify(code)}`)
  assert.equal(hit![1], cls, `${JSON.stringify(text)} in ${JSON.stringify(code)}`)
}

test("keywords are told apart by what they do", () => {
  has("if (a) b else c", "if", "controlKeyword")
  has("for (i in x) next", "for", "controlKeyword")
  has("for (i in x) next", "in", "operatorKeyword")
  has("while (TRUE) break", "break", "controlKeyword")
  has("f <- function(x) x", "function", "definitionKeyword")
  has("f <- \\(x) x", "\\", "definitionKeyword")
})

test("a name being written is coloured as a definition", () => {
  has("f <- function(x) x", "f", "definition")
  has("total = 0", "total", "definition")
  has("1 -> answer", "answer", "definition")
  has("f <- function(n, base = 2) n", "n", "definition")
  has("f <- function(...) list(...)", "...", "definition")
  has("`odd name` <- 1", "`odd name`", "definition")
})

test("a name being read is a variable", () => {
  has("print(x)", "x", "variableName")
  has("f <- function(...) list(...)", "...", "dots", 1)
  has("y <- x + 1", "x", "variableName")
})

test("a call is coloured as a call", () => {
  has("mean(x)", "mean", "functionCall")
  has("stats::median(x)", "median", "functionCall")
  has("stats::median(x)", "stats", "namespace")
  has("obj$fn(1)", "fn", "methodCall")
  has("`my fun`(1)", "`my fun`", "functionCall")
})

test("what stands after a dollar or a slot is a property", () => {
  has("df$count", "count", "propertyName")
  has("obj@slot", "slot", "propertyName")
  has("df$count", "$", "deref")
})

test("a named argument carries a label", () => {
  has("plot(x, main = 't')", "main", "labelName")
  has("plot(x, main = 't')", "x", "variableName")
})

test("every kind of string is a string", () => {
  has('s <- "hi"', '"hi"', "string")
  has("s <- 'hi'", "'hi'", "string")
  has('s <- r"(a\\d)"', 'r"(a\\d)"', "string")
  has('s <- "a\\nb"', "\\n", "escape")
})

test("a comment says which kind it is", () => {
  has("# note\nx <- 1", "# note", "comment")
  has("#' @param x a number\nf <- function(x) x", "#' @param x a number", "docComment")
  has("#!/usr/bin/env Rscript\nx <- 1", "#!/usr/bin/env Rscript", "shebang")
})

test("literals", () => {
  has("n <- 42", "42", "number")
  has("n <- 1.5e3", "1.5e3", "number")
  has("n <- 42L", "42L", "number")
  has("b <- TRUE", "TRUE", "bool")
  has("z <- NULL", "NULL", "null")
  has("z <- NA_character_", "NA_character_", "atom")
  has("z <- Inf", "Inf", "atom")
})

test("operators", () => {
  has("x <- 1", "<-", "assign")
  has("x := 1", ":=", "assign")
  has("a + b", "+", "arithmetic")
  has("a >= b", ">=", "compare")
  has("a && b", "&&", "logic")
  has("x |> f()", "|>", "pipe")
  has("x %in% y", "%in%", "operator")
  has("y ~ x", "~", "operator")
})

function indentAfter(code: string) {
  const state = EditorState.create({doc: code, extensions: [r()]})
  return getIndentation(state, code.length)
}

// The unit is the editor's, and two spaces is what CodeMirror hands a language
// that has not been told otherwise.
test("a body indents by one unit", () => {
  assert.equal(indentAfter("f <- function(x) {\n"), 2)
  assert.equal(indentAfter("f <- function(x) {\n  if (x) {\n"), 4)
  assert.equal(indentAfter("for (i in x) {\n"), 2)
})

test("an argument list indents to its bracket", () => {
  assert.equal(indentAfter("plot(x,\n"), 5)
})

test("a body written without braces indents once and then stops", () => {
  assert.equal(indentAfter("if (x)\n"), 2)
  const code = "if (x)\n  a()\nelse\n"
  const state = EditorState.create({doc: code, extensions: [r()]})
  assert.equal(getIndentation(state, code.indexOf("else")), 0)
})

test("a block folds", () => {
  const code = "f <- function(x) {\n  g(x)\n  x\n}\n"
  const state = EditorState.create({doc: code, extensions: [r()]})
  const range = foldable(state, 0, code.indexOf("\n"))
  assert.ok(range, "the function body did not fold")
  assert.ok(code.slice(range!.from, range!.to).includes("g(x)"))
})

test("the language knows how to comment out a line", () => {
  const state = EditorState.create({doc: "x <- 1", extensions: [r()]})
  const data = state.languageDataAt<{line: string}>("commentTokens", 0)[0]
  assert.equal(data.line, "#")
})
