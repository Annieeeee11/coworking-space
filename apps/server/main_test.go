package main

import (
	"os"
	"testing"
)

// Most tests drop people straight into rooms; TestWalkingSpeed turns the
// walking limits back on.
func TestMain(m *testing.M) {
	walkLimits = false
	loopbackShared = false // test browsers all come from 127.0.0.1: treat it as one address
	os.Exit(m.Run())
}
