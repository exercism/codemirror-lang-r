import {ContextTracker, ExternalTokenizer, InputStream, Stack} from "@lezer/lr"
import {
  space,
  newline,
  LineComment,
  DocComment,
  insertSemi,
  DoubleStart,
  DoubleContent,
  DoubleEnd,
  SingleStart,
  SingleContent,
  SingleEnd,
  Escape,
  RawString
} from "./parser.terms.js"

const enum Ch {
  EOF = -1,
  Tab = 9,
  Newline = 10,
  VTab = 11,
  FormFeed = 12,
  Return = 13,
  Space = 32,
  Quote = 34,
  Hash = 35,
  Apostrophe = 39,
  ParenL = 40,
  ParenR = 41,
  Dash = 45,
  Digit0 = 48,
  Digit7 = 55,
  Digit9 = 57,
  UpperA = 65,
  UpperR = 82,
  UpperU = 85,
  UpperZ = 90,
  Backslash = 92,
  BracketL = 91,
  BracketR = 93,
  Underscore = 95,
  Backtick = 96,
  LowerA = 97,
  LowerE = 101,
  LowerL = 108,
  LowerR = 114,
  LowerS = 115,
  LowerU = 117,
  LowerX = 120,
  LowerZ = 122,
  BraceL = 123,
  BraceR = 125,
  NonAscii = 161
}

// ── Line breaks ───────────────────────────────────────────────────────────────

// Whether a line break stands between the last token that meant anything and
// the cursor. Whitespace and comments carry the answer forward, because a
// comment on its own line must not hide the break that follows it; everything
// else replaces it.
export const trackNewline = new ContextTracker<boolean>({
  start: false,
  shift(context, term) {
    return term == LineComment || term == DocComment || term == space
      ? context
      : term == newline
  },
  strict: false
})

function isSpace(ch: number) {
  return (
    ch == Ch.Space || ch == Ch.Tab || ch == Ch.Newline || ch == Ch.Return ||
    ch == Ch.VTab || ch == Ch.FormFeed || ch == 160 || ch == 0xfeff
  )
}

function isLetter(ch: number) {
  return (ch >= Ch.LowerA && ch <= Ch.LowerZ) || (ch >= Ch.UpperA && ch <= Ch.UpperZ)
}

function isNameChar(ch: number) {
  return (
    isLetter(ch) ||
    (ch >= Ch.Digit0 && ch <= Ch.Digit9) ||
    ch == Ch.Underscore ||
    ch == 46 ||
    ch >= Ch.NonAscii
  )
}

// The one word in R a line break may stand in front of.
//
//     if (n > 0)
//       "some"
//     else
//       "none"
//
// R itself refuses this at the top of a file and accepts it inside braces,
// where the rest of the expression is still to come. The distinction is not
// worth keeping: a highlighter that reads the second `if` of a chain as a
// statement of its own colours the same words the same way and then loses the
// tree that folding and indentation are read from.
function continuesLine(input: InputStream) {
  if (input.next != Ch.LowerE) return false
  const word = [Ch.LowerE, Ch.LowerL, Ch.LowerS, Ch.LowerE]
  for (let i = 0; i < word.length; i++) if (input.peek(i) != word[i]) return false
  return !isNameChar(input.peek(word.length))
}

// The line break that finished an expression, as a token of no width.
//
// R's own parser is handed every line break and decides what to do with it by
// the state it is in, and `canShift` is the same question asked from the other
// side: it is true exactly where an expression may end, which is nowhere inside
// a bracket and nowhere after an operator that is still waiting for its right
// hand side. That is the whole rule. R never continues an expression that could
// have stood on its own, which is why `x <- 1` and a following line holding
// `-2` are two expressions rather than a subtraction.
export const insertSemicolon = new ExternalTokenizer((input: InputStream, stack: Stack) => {
  const next = input.next
  // Whitespace and comments are skipped by the grammar. Both carry the line
  // break forward, so the decision is only postponed to the token they precede.
  if (isSpace(next) || next == Ch.Hash) return
  if (!stack.canShift(insertSemi)) return
  // A brace closes whatever the last expression in it was, and so does the end
  // of the file, whether or not a line break came first.
  if (next == Ch.BraceR || next == Ch.EOF) return input.acceptToken(insertSemi)
  if (!stack.context) return
  if (continuesLine(input)) return
  input.acceptToken(insertSemi)
}, {contextual: true})

// ── Strings ───────────────────────────────────────────────────────────────────

// A string is handed over in pieces so that the escapes inside it can be
// coloured apart from the text around them. The two quote characters have a set
// of tokens each, which is what tells the tokenizer which quote it is looking
// for: asking the parser whether it could shift the content of a double quoted
// string answers it without any state being kept here.
//
// R's strings may hold a line break, and plenty of the messages in its own
// standard library do.
export const strings = new ExternalTokenizer((input: InputStream, stack: Stack) => {
  if (stack.canShift(DoubleContent)) return readQuoted(input, Ch.Quote, DoubleContent, DoubleEnd)
  if (stack.canShift(SingleContent)) return readQuoted(input, Ch.Apostrophe, SingleContent, SingleEnd)

  if (input.next == Ch.LowerR || input.next == Ch.UpperR) return readRaw(input)

  if (input.next == Ch.Quote) {
    input.advance()
    return input.acceptToken(DoubleStart)
  }
  if (input.next == Ch.Apostrophe) {
    input.advance()
    return input.acceptToken(SingleStart)
  }
})

function readQuoted(input: InputStream, quote: number, content: number, end: number) {
  if (input.next == quote) {
    input.advance()
    return input.acceptToken(end)
  }
  if (input.next == Ch.Backslash) return readEscape(input)
  let length = 0
  for (;;) {
    const ch = input.peek(length)
    if (ch == Ch.EOF || ch == quote || ch == Ch.Backslash) break
    length++
  }
  if (!length) return
  input.advance(length)
  input.acceptToken(content)
}

/// The escapes R's parser accepts, which are C's with two spellings of a code
/// point added: `é`, `\u{e9}` and their eight digit twins.
function readEscape(input: InputStream) {
  let length = 1
  const marker = input.peek(1)
  if (marker == Ch.LowerX) {
    length = 2
    while (length < 4 && isHex(input.peek(length))) length++
  } else if (marker == Ch.LowerU || marker == Ch.UpperU) {
    const limit = marker == Ch.LowerU ? 4 : 8
    length = 2
    if (input.peek(2) == Ch.BraceL) {
      length = 3
      while (isHex(input.peek(length))) length++
      if (input.peek(length) == Ch.BraceR) length++
    } else {
      while (length < 2 + limit && isHex(input.peek(length))) length++
    }
  } else if (marker >= Ch.Digit0 && marker <= Ch.Digit7) {
    length = 2
    while (length < 4 && input.peek(length) >= Ch.Digit0 && input.peek(length) <= Ch.Digit7) length++
  } else if (marker == Ch.EOF) {
    return
  } else {
    length = 2
  }
  input.advance(length)
  input.acceptToken(Escape)
}

function isHex(ch: number) {
  return (
    (ch >= Ch.Digit0 && ch <= Ch.Digit9) ||
    (ch >= Ch.LowerA && ch <= Ch.LowerA + 5) ||
    (ch >= Ch.UpperA && ch <= Ch.UpperA + 5)
  )
}

/// The bracket that closes the one a raw string opened with.
function closingBracket(ch: number) {
  return ch == Ch.ParenL ? Ch.ParenR : ch == Ch.BracketL ? Ch.BracketR : ch == Ch.BraceL ? Ch.BraceR : 0
}

// `r"(...)"` holds whatever is between its brackets, backslashes included,
// which is what makes it the way a regular expression is written in R since
// 4.0. The dashes are there for text that holds the closing bracket itself:
// `r"---(a)"b)---"` ends at the three dashes it opened with and nowhere else,
// so the opener has to be counted and matched.
function readRaw(input: InputStream) {
  const quote = input.peek(1)
  if (quote != Ch.Quote && quote != Ch.Apostrophe) return
  let dashes = 0
  while (input.peek(2 + dashes) == Ch.Dash) dashes++
  const open = input.peek(2 + dashes)
  const close = closingBracket(open)
  if (!close) return

  let length = 3 + dashes
  for (;;) {
    const ch = input.peek(length)
    if (ch == Ch.EOF) break
    if (ch == close) {
      let after = length + 1,
        seen = 0
      while (seen < dashes && input.peek(after) == Ch.Dash) {
        after++
        seen++
      }
      if (seen == dashes && input.peek(after) == quote) {
        length = after + 1
        break
      }
    }
    length++
  }
  input.advance(length)
  input.acceptToken(RawString)
}
