package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// The office gets a Cloudflare relay login with its token, drops the port 53
// addresses, and hands the login to joining browsers, never the token.
func TestCloudflareRelay(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tok" || r.URL.Path != "/v1/turn/keys/kid/credentials/generate-ice-servers" {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		w.Write([]byte(`{"iceServers":[{"urls":["stun:stun.cloudflare.com:3478","stun:stun.cloudflare.com:53"]},
			{"urls":["turn:turn.cloudflare.com:3478?transport=udp","turn:turn.cloudflare.com:53?transport=udp","turns:turn.cloudflare.com:443?transport=tcp"],"username":"u1","credential":"c1"}]}`))
	}))
	defer srv.Close()

	bad := &CloudflareTURN{KeyID: "kid", Token: "wrong", API: srv.URL}
	if err := bad.renew(context.Background()); err == nil || strings.Contains(err.Error(), "wrong") || bad.Servers() != nil {
		t.Fatalf("a refused token: err=%v servers=%v", err, bad.Servers())
	}

	cf := &CloudflareTURN{KeyID: "kid", Token: "tok", API: srv.URL}
	if err := cf.renew(context.Background()); err != nil {
		t.Fatal(err)
	}
	h := NewHub()
	h.Relay = cf.Servers
	b, _ := json.Marshal(h.iceFor("p1"))
	got := string(b)
	for _, want := range []string{"stun.l.google.com", "turn.cloudflare.com:3478", "turns:turn.cloudflare.com:443", `"username":"u1"`} {
		if !strings.Contains(got, want) {
			t.Errorf("ice is missing %s: %s", want, got)
		}
	}
	if strings.Contains(got, ":53") || strings.Contains(got, "tok") {
		t.Errorf("ice has a port 53 address or the token: %s", got)
	}
	if len(h.ICE) != 1 {
		t.Errorf("the relay was added to the shared list: %v", h.ICE)
	}
}
