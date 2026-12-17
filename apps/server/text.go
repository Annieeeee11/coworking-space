package main

import (
	"strings"
	"unicode"
)

// Text people type goes to everyone's screen, so it is cleaned of
// characters that don't show (zero-width spaces, direction overrides…).
// Those let a name pass as someone else's ("alice" plus a zero-width space)
// or make a message read backwards to hide a link.

// invisible reports whether r is a control or formatting character.
// keepJoiner keeps the zero-width joiner that glues emoji like 👩‍💻.
func invisible(r rune, keepJoiner bool) bool {
	if r == '‍' && keepJoiner {
		return false
	}
	return unicode.IsControl(r) || unicode.Is(unicode.Cf, r)
}

// cleanName is a display name: visible characters only, single spaces,
// at most max runes.
func cleanName(s string, max int) string {
	s = strings.Map(func(r rune) rune {
		if invisible(r, false) {
			return -1
		}
		return r
	}, s)
	return clipRunes(strings.Join(strings.Fields(s), " "), max)
}

// cleanChat trims a chat line to one tidy message, or "" if there is nothing.
func cleanChat(s string) string {
	s = strings.Map(func(r rune) rune {
		if r == '\n' || r == '\t' {
			return ' '
		}
		if invisible(r, true) {
			return -1
		}
		return r
	}, s)
	return clipRunes(strings.TrimSpace(s), chatMaxRunes)
}

// lookalikes maps letters that look like Latin ones (Cyrillic, Greek,
// digits) to the Latin letter, after lowercasing.
var lookalikes = map[rune]rune{
	// Cyrillic
	'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'з': '3', 'һ': 'h', 'і': 'l', 'ї': 'l', 'ј': 'j', 'к': 'k', 'м': 'm',
	'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'ѕ': 's', 'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'ь': 'b', 'ӏ': 'l',
	// Greek
	'α': 'a', 'β': 'b', 'ε': 'e', 'ζ': 'z', 'η': 'n', 'ι': 'l', 'κ': 'k', 'μ': 'm', 'ν': 'v', 'ο': 'o', 'ρ': 'p',
	'τ': 't', 'υ': 'u', 'χ': 'x', 'ω': 'w',
	// Latin and digits that pass for each other
	'i': 'l', '1': 'l', '|': 'l', '0': 'o',
}

// nameKey is what two names are compared by: case, combining marks,
// full-width forms and look-alike letters don't count, so "Аlice" (Cyrillic А),
// "ALICE" and "Ａｌｉｃｅ" all clash with "alice".
func nameKey(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(cleanName(s, 64)) {
		if r >= 0xFF01 && r <= 0xFF5E { // full-width ASCII
			r = unicode.ToLower(r - 0xFEE0)
		}
		if unicode.Is(unicode.Mn, r) { // combining accents and marks
			continue
		}
		if l, ok := lookalikes[r]; ok {
			r = l
		}
		b.WriteRune(r)
	}
	return b.String()
}
