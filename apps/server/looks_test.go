package main

import "testing"

func TestValidLook(t *testing.T) {
	for _, ok := range []string{"hoodie", "robot", "c1-0-0-0-0-0-0", "c1-3-5-7-3-9-5"} {
		if !validLook(ok) {
			t.Errorf("%q should be valid", ok)
		}
	}
	for _, bad := range []string{"", "alien", "c1-4-0-0-0-0-0", "c1-0-6-0-0-0-0", "c1-0-0-0-0-0", "c1-0-0-0-0-0-0-", "c1-0-0-0-0-0-0-0", "c2-0-0-0-0-0-0", "c1+0-0-0-0-0-0", "c1-0-0-0-0-a-0", "c1-0-0-0-0-0-\x00"} {
		if validLook(bad) {
			t.Errorf("%q should be refused", bad)
		}
	}
}
