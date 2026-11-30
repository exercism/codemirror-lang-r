## 1.0.2

The word being typed is no longer offered as a name it declares itself.

## 1.0.1

The README is restructured. This release is the first published from GitHub Actions, with npm provenance.

## 1.0.0

This is Exercism's first release of the package, published as
`@exercism/codemirror-lang-r`. It adds completion of the names assigned in the
file, function parameters, loop variables, snippets and more of base R.

## 0.1.1 (2026-08-06)

The repository link, which npm renders as a link and a browser cannot follow
with `git+` in front of it.

## 0.1.0 (2026-08-02)

### First release

R language support: a Lezer grammar ported from R's own `gram.y`, plus
highlighting, folding, indentation and completion.

CodeMirror has never shipped R. What stands in for it is the stream mode
carried over from CodeMirror 5, which colours a keyword list and builds no
tree. The one other Lezer grammar on npm reads 28% of real R, having no unary
minus, no `<` or `>`, no `:`, no `|>`, no `%in%`, no braceless body, no `\(x)`
and no raw string.

The grammar was developed against 2 322 files from R itself, ggplot2, dplyr,
tidyr, data.table, shiny, testthat and devtools, of which 99.70% parse with no
error node. The seven that do not are not R.
