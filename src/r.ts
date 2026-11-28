import {parser} from "./parser.js"
import {
  LRLanguage,
  LanguageSupport,
  indentNodeProp,
  foldNodeProp,
  foldInside,
  delimitedIndent,
  continuedIndent
} from "@codemirror/language"
import {styleTags, tags as t} from "@lezer/highlight"
import {completeFromList, CompletionSource} from "@codemirror/autocomplete"
import {localCompletionSource, outsideLiterals, snippets} from "./complete.js"

const bracketed = "ArgList ParamList ParenExpression"

const subscripted = "SubsetExpression Subset2Expression"

export const rLanguage = LRLanguage.define({
  name: "r",
  parser: parser.configure({
    props: [
      indentNodeProp.add({
        Block: delimitedIndent({closing: "}"}),
        [bracketed]: delimitedIndent({closing: ")"}),
        [subscripted]: delimitedIndent({closing: "]"}),
        // A body written without braces is one line of its own, and the line
        // after it belongs to whatever held the body rather than to the body.
        "IfExpression ForExpression WhileExpression RepeatExpression":
          continuedIndent({except: /^\s*(else\b|\})/}),
        FunctionDefinition: continuedIndent({except: /^\s*\}/})
      }),
      foldNodeProp.add({
        Block: foldInside,
        [bracketed]: foldInside,
        [subscripted]: foldInside
      }),
      styleTags({
        "if else for while repeat break next": t.controlKeyword,
        function: t.definitionKeyword,
        "Lambda/...": t.definitionKeyword,
        in: t.operatorKeyword,
        Boolean: t.bool,
        Null: t.null,
        "NA Special": t.atom,
        Number: t.number,
        Integer: t.integer,
        Complex: t.number,
        "String RawString": t.string,
        "DoubleStart DoubleContent DoubleEnd": t.string,
        "SingleStart SingleContent SingleEnd": t.string,
        Escape: t.escape,
        Shebang: t.processingInstruction,
        LineComment: t.lineComment,
        DocComment: t.docComment,
        Dots: t.special(t.variableName),
        Placeholder: t.special(t.variableName),
        // The name a function is given, which in R is the name a value is given
        // and nothing else. `AssignTarget` is the one place a name is being
        // written rather than read.
        "AssignTarget/Identifier AssignTarget/BacktickName": t.definition(t.variableName),
        "AssignTarget/String": t.definition(t.string),
        "ParamName/Identifier": t.definition(t.variableName),
        "ParamName/Dots": t.definition(t.special(t.variableName)),
        "CallExpression/Identifier CallExpression/BacktickName": t.function(t.variableName),
        "CallExpression/NamespaceExpression/Identifier": t.function(t.variableName),
        "CallExpression/DollarExpression/PropertyName/Identifier": t.function(t.propertyName),
        "PackageName/Identifier PackageName/String": t.namespace,
        "PropertyName/Identifier PropertyName/BacktickName PropertyName/String": t.propertyName,
        "ArgName/Identifier ArgName/String ArgName/BacktickName": t.labelName,
        "Identifier BacktickName": t.variableName,
        // An operator node holds the characters it is made of as a child, and a
        // tag on the parent is covered by an untagged child standing over the
        // same text. The `/...` selector is the one that reaches through.
        // `CompareOp` and `SpecialOp` are tokens and have nothing to reach.
        "ArithOp/...": t.arithmeticOperator,
        "LogicOp/...": t.logicOperator,
        CompareOp: t.compareOperator,
        SpecialOp: t.operator,
        "PipeOp/... PipeBindOp/...": t.controlOperator,
        "FormulaOp/... RangeOp/...": t.operator,
        HelpOp: t.operator,
        "LeftAssignOp/... RightAssignOp/... EqAssignOp/...": t.definitionOperator,
        "ArgOp/... DefaultOp/...": t.definitionOperator,
        "DollarOp/... NamespaceOp/...": t.derefOperator,
        "( )": t.paren,
        "[ [[ ]": t.squareBracket,
        "{ }": t.brace,
        ", ;": t.separator
      })
    ]
  }),
  languageData: {
    commentTokens: {line: "#"},
    closeBrackets: {brackets: ["(", "[", "{", "'", '"', "`"]},
    indentOnInput: /^\s*[}\])]$/
  }
})

const keywords = (
  "if else for while repeat function break next in TRUE FALSE NULL NA Inf NaN " +
  "NA_integer_ NA_real_ NA_character_ NA_complex_"
)
  .split(" ")
  .map(label => ({label, type: "keyword"}))

// The corner of base R somebody reaches for without looking it up. Anything a
// package brings with it is left out: `library` proposes it and this list
// cannot know what was loaded.
const functions = [
  "c", "vector", "list", "length", "names", "rev", "sort", "order", "unique",
  "seq", "seq_len", "seq_along", "rep", "head", "tail", "which", "which.max",
  "which.min", "match", "setdiff", "union", "intersect", "any", "all", "is.na",
  "is.null", "is.numeric", "is.character", "is.logical", "is.function",
  "as.numeric", "as.integer", "as.character", "as.logical", "as.factor",
  "factor", "levels", "nchar", "substr", "substring", "strsplit", "paste",
  "paste0", "sprintf", "format", "formatC", "trimws", "toupper", "tolower",
  "gsub", "sub", "grepl", "grep", "regmatches", "startsWith", "endsWith",
  "sum", "mean", "median", "var", "sd", "min", "max", "range", "abs", "round",
  "signif", "floor", "ceiling", "sqrt", "exp", "log", "log2", "log10",
  "cumsum", "prod", "diff", "table", "tabulate", "quantile", "scale",
  "matrix", "array", "dim", "nrow", "ncol", "rownames", "colnames", "t",
  "cbind", "rbind", "apply", "lapply", "sapply", "vapply", "mapply", "Map",
  "Reduce", "Filter", "do.call", "outer", "aggregate", "split", "by",
  "data.frame", "merge", "subset", "transform", "with", "within", "str",
  "summary", "print", "cat", "message", "warning", "stop", "stopifnot",
  "tryCatch", "try", "on.exit", "invisible", "identical", "all.equal",
  "inherits", "class", "attr", "attributes", "structure", "unlist", "setNames",
  "readline", "readLines", "writeLines", "readRDS", "saveRDS", "read.csv",
  "write.csv", "file", "nchar", "Sys.time", "Sys.Date", "set.seed", "sample",
  "runif", "rnorm", "library", "require", "requireNamespace", "source",
  "suppressWarnings", "suppressMessages", "Recall", "missing", "nargs",
  "environment", "new.env", "get", "exists", "assign", "rm", "ls",
  "UseMethod", "NextMethod", "setClass", "setGeneric", "setMethod", "new",
  "R6Class", "switch", "ifelse", "nlevels", "rapply", "return", "numeric",
  "character", "logical", "integer", "double", "append", "unname", "strrep",
  "utf8ToInt", "intToUtf8", "chartr", "casefold", "charToRaw", "rawToChar",
  "strtoi", "bitwAnd", "bitwOr", "bitwXor", "bitwNot", "bitwShiftL",
  "bitwShiftR", "intToBits", "as.hexmode", "as.roman", "choose", "factorial",
  "trunc", "sign", "pmin", "pmax", "cumprod", "cummax", "cummin", "rank",
  "duplicated", "anyDuplicated", "is.element", "isTRUE", "isFALSE", "xor",
  "nchar", "typeof", "mode", "is.list", "is.vector", "is.integer",
  "is.double", "as.list", "as.vector", "as.double", "row.names", "rowSums",
  "colSums", "rowMeans", "colMeans", "diag", "Re", "Im", "Mod", "Conj",
  "regexpr", "gregexpr", "regexec", "sprintf", "toString", "Negate", "Find",
  "Position", "identity", "Vectorize", "local", "vapply", "mapply",
  "conditionMessage", "simpleError", "warningCondition", "errorCondition",
  "as.Date", "as.POSIXct", "as.POSIXlt", "difftime", "strftime", "strptime",
  "weekdays", "months", "ISOdate", "ISOdatetime", "nchar", "max", "min",
  "emptyenv", "globalenv", "sys.function", "match.arg", "is.environment"
].filter((label, i, all) => all.indexOf(label) == i).map(label => ({label, type: "function"}))

const constants = [
  "T", "F", "pi", "letters", "LETTERS", "month.name", "month.abb"
].map(label => ({label, type: "constant"}))

/// Autocompletion for R's reserved words, the snippets, and the part of base R
/// that is reached for often enough to be worth proposing. It offers nothing
/// inside strings and comments.
export const rCompletion: CompletionSource = outsideLiterals(
  completeFromList([...snippets, ...keywords, ...functions, ...constants])
)

/// R language support, with completion for the reserved words, snippets, base R
/// and the names assigned in the file.
export function r() {
  return new LanguageSupport(rLanguage, [
    rLanguage.data.of({autocomplete: rCompletion}),
    rLanguage.data.of({autocomplete: localCompletionSource})
  ])
}

export {parser, localCompletionSource, snippets}
