package main

import "strings"

// Snippet turns message text into one short line: first non-empty line,
// whitespace collapsed, at most 80 runes. Letter case is kept.
func Snippet(s string) string {
	for _, line := range strings.Split(s, "\n") {
		line = strings.Join(strings.Fields(line), " ")
		line = strings.TrimLeft(line, "#>*- ")
		if line != "" {
			return clipRunes(line, 80)
		}
	}
	return ""
}

// clipRunes cuts s to n runes, ending in an ellipsis when it was cut.
func clipRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	if n <= 1 {
		return "…"
	}
	return strings.TrimRight(string(r[:n-1]), " ") + "…"
}
