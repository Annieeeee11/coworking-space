package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
)

// CloudflareTURN hands out logins for Cloudflare's TURN relay (free up to a
// generous monthly amount), for offices without a relay of their own. The
// office asks Cloudflare for a login that runs out after relayTTL, renews it
// well before that, and gives it to the browsers joining. The API token
// never leaves this process.
type CloudflareTURN struct {
	KeyID, Token string
	API          string // https://rtc.live.cloudflare.com; a test server in tests
	Client       *http.Client

	mu      sync.Mutex
	servers []any
	until   time.Time
}

const (
	relayTTL   = 12 * time.Hour
	relayRenew = 4 * time.Hour // renew while the current login has hours left
)

// Servers is the current relay login, or nothing when there is none yet or
// it ran out.
func (c *CloudflareTURN) Servers() []any {
	c.mu.Lock()
	defer c.mu.Unlock()
	if time.Now().After(c.until) {
		return nil
	}
	return c.servers
}

// Run keeps a login ready until ctx ends: renewed every relayRenew, retried
// every minute after a failure.
func (c *CloudflareTURN) Run(ctx context.Context) {
	for {
		wait := relayRenew
		if err := c.renew(ctx); err != nil {
			log.Printf("TURN relay: couldn't get a login from Cloudflare: %v", err)
			wait = time.Minute
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

func (c *CloudflareTURN) renew(ctx context.Context) error {
	api := c.API
	if api == "" {
		api = "https://rtc.live.cloudflare.com"
	}
	client := c.Client
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	body, _ := json.Marshal(map[string]any{"ttl": int(relayTTL.Seconds())})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		api+"/v1/turn/keys/"+c.KeyID+"/credentials/generate-ice-servers", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Content-Type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return fmt.Errorf("Cloudflare answered %s (check CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_TOKEN)", res.Status)
	}
	var out struct {
		ICE json.RawMessage `json:"iceServers"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&out); err != nil {
		return fmt.Errorf("unreadable answer: %v", err)
	}
	servers := relayServers(out.ICE)
	if len(servers) == 0 {
		return fmt.Errorf("the answer had no relay in it")
	}
	c.mu.Lock()
	c.servers, c.until = servers, time.Now().Add(relayTTL-time.Minute)
	c.mu.Unlock()
	return nil
}

// relayServers reads Cloudflare's iceServers (a list, or one server in older
// answers) and drops port 53 addresses, which browsers block and only wait on.
func relayServers(raw json.RawMessage) []any {
	type server struct {
		URLs       any    `json:"urls"`
		Username   string `json:"username,omitempty"`
		Credential string `json:"credential,omitempty"`
	}
	var list []server
	if json.Unmarshal(raw, &list) != nil {
		var one server
		if json.Unmarshal(raw, &one) != nil {
			return nil
		}
		list = []server{one}
	}
	var out []any
	for _, s := range list {
		var urls []string
		switch u := s.URLs.(type) {
		case string:
			urls = []string{u}
		case []any:
			for _, x := range u {
				if v, ok := x.(string); ok {
					urls = append(urls, v)
				}
			}
		}
		keep := urls[:0]
		for _, u := range urls {
			if !strings.Contains(u, ":53?") && !strings.HasSuffix(u, ":53") {
				keep = append(keep, u)
			}
		}
		if len(keep) == 0 {
			continue
		}
		m := map[string]any{"urls": keep}
		if s.Username != "" {
			m["username"], m["credential"] = s.Username, s.Credential
		}
		out = append(out, m)
	}
	return out
}
