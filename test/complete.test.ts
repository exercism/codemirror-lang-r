// These tests put the cursor at the `‸` in each snippet of code and ask every
// completion source the language provides what it would offer there.

import {test} from "node:test"
import assert from "node:assert"
import {r, snippets} from "../dist/index.js"
import {EditorState} from "@codemirror/state"
import {ensureSyntaxTree} from "@codemirror/language"
import {CompletionContext} from "@codemirror/autocomplete"
import type {CompletionResult, CompletionSource} from "@codemirror/autocomplete"

async function labelsAt(code: string, explicit = true) {
  const pos = code.indexOf("‸")
  const doc = code.slice(0, pos) + code.slice(pos + 1)
  // A new state parses for a few milliseconds and then stops, which on a busy
  // machine leaves the tree unfinished. This finishes the parse, and the empty
  // transaction hands the finished tree to the state.
  const created = EditorState.create({doc, extensions: [r()]})
  ensureSyntaxTree(created, doc.length, 5000)
  const state = created.update({}).state
  const context = new CompletionContext(state, pos, explicit)
  const sources = state.languageDataAt<CompletionSource>("autocomplete", pos)
  const labels: string[] = []
  for (const source of sources) {
    const result = (await source(context)) as CompletionResult | null
    if (result) for (const option of result.options) labels.push(option.label)
  }
  return labels
}

async function offers(code: string, ...names: string[]) {
  const labels = await labelsAt(code)
  for (const name of names)
    assert.ok(labels.includes(name), `expected ${name} at the cursor in ${JSON.stringify(code)}`)
}

async function withholds(code: string, ...names: string[]) {
  const labels = await labelsAt(code)
  for (const name of names)
    assert.ok(!labels.includes(name), `did not expect ${name} at the cursor in ${JSON.stringify(code)}`)
}

test("keywords and base R functions are offered", async () => {
  await offers("x <- pas‸", "paste", "paste0")
  await offers("x <- sap‸", "sapply")
  await offers("for (i in seq_‸", "seq_along", "seq_len")
  await offers("x <- ret‸", "return")
  await offers("x <- NU‸", "NULL")
  await offers("x <- let‸", "letters", "LETTERS")
})

test("snippets are offered for the common constructs", async () => {
  const labels = snippets.map(s => s.label)
  for (const label of ["function", "if", "for", "while", "repeat", "switch"])
    assert.ok(labels.includes(label), `no ${label} snippet`)
  await offers("fun‸", "function")
  await offers("rep‸", "repeat")
  await offers("swi‸", "switch")
})

test("names assigned at the top of the file are offered everywhere", async () => {
  await offers("limit <- 10\ntotal = 0\n5 -> answer\nx <- ‸", "limit", "total", "answer")
  await offers("x <- lim‸\nlimit <- 10", "limit")
  await offers("double <- function(x) x * 2\nf <- function(y) dou‸", "double")
  await offers("`odd name` <- 1\nx <- ‸", "`odd name`")
})

test("a function's parameters are offered inside it only", async () => {
  await offers("area <- function(width, height = 1) {\n  wid‸\n}", "width", "height")
  await offers("area <- function(width, height) wid‸", "width")
  await offers("area <- \\(width) wid‸", "width")
  await withholds("area <- function(width) width\nx <- wid‸", "width")
})

test("names assigned inside a function stay inside it", async () => {
  await offers("f <- function(n) {\n  if (n > 1) {\n    acc <- 1\n  }\n  ac‸\n}", "acc")
  await withholds("f <- function(n) {\n  acc <- 1\n}\nx <- ac‸", "acc")
  await offers("outer <- function(a) {\n  b <- 1\n  inner <- function(d) {\n    ‸\n  }\n}", "a", "b", "d", "inner", "outer")
  await withholds("outer <- function(a) {\n  inner <- function(d) d\n  ‸\n}", "d")
})

test("loop variables are offered", async () => {
  await offers("f <- function(xs) {\n  for (item in xs) {\n    print(ite‸)\n  }\n}", "item")
  await offers("for (i in 1:3) print(‸)", "i")
})

test("a global assignment with <<- is offered at the top", async () => {
  await offers("bump <- function() {\n  counter <<- counter + 1\n}\nx <- cou‸", "counter")
})

test("a changed value declares no new name", async () => {
  await withholds("names(x) <- c('a')\nx[1] <- 2\nx$a <- 3\ny <- ‸", "a")
})

test("nothing is offered inside strings and comments", async () => {
  await withholds("limit <- 1\nx <- \"li‸\"", "limit")
  await withholds("limit <- 1\n# li‸", "limit", "list")
  await withholds("x <- 'pas‸'", "paste")
})

test("nothing from the file is offered after a dollar or a namespace", async () => {
  await withholds("count <- 1\ndf$cou‸", "count")
  await withholds("count <- 1\nbase::cou‸", "count")
})
