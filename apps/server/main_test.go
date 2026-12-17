package main

import (
	"os"
	"testing"
)

// Most tests drop people straight into rooms; TestWalkingSpeed turns the
// walking limits back on.
func TestMain(m *testing.M) {
	walkLimits = false
	os.Exit(m.Run())
}
