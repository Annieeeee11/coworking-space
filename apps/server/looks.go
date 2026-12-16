package main

import "strings"

// Presets anyone can pick by name.
var looks = map[string]bool{"hoodie": true, "simple": true, "cat": true, "robot": true}

// customLookRanges is how many choices each part of a custom look has: body
// type, skin, hair colour, hair style, top colour, bottom colour. The browser
// draws from palettes of exactly these sizes (web/src/engine/looks.js).
var customLookRanges = [6]int{4, 6, 8, 4, 10, 6}

// validLook reports whether s is a preset name or a custom look code
// "c1-T-S-H-Y-O-B" with every part in range.
func validLook(s string) bool {
	if looks[s] {
		return true
	}
	rest, ok := strings.CutPrefix(s, "c1")
	if !ok || len(rest) != 2*len(customLookRanges) {
		return false
	}
	for i, limit := range customLookRanges {
		dash, d := rest[2*i], rest[2*i+1]
		if dash != '-' || d < '0' || int(d-'0') >= limit {
			return false
		}
	}
	return true
}
