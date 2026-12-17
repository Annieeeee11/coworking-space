package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// mcpOffice is an httptest office wired like main.go.
func mcpOffice(t *testing.T, hostKey string) (*Hub, *fakeSender, string) {
	t.Helper()
	h := NewHub()
	fs := &fakeSender{}
	office := NewOffice(Owner{ID: OwnerID(hostKey), Name: "vaanya"}, "owner", h,
		fakeLocal{map[string]Bot{"a": {ID: "a", Name: "Juno", Task: "fix the login bug", State: "working"}, "b": {ID: "b", Name: "Pico"}}}, fs)
	office.SetHostKey(hostKey)
	h.resolve = office.Resolve
	api := &API{Hub: h, Office: office}
	mux := http.NewServeMux()
	mux.HandleFunc("/ws", h.ServeWS)
	mux.HandleFunc("/api/bots", func(rw http.ResponseWriter, r *http.Request) {
		writeJSON(rw, 200, map[string]any{"bots": office.Views(), "owners": office.Owners(), "people": h.People()})
	})
	mux.HandleFunc("/api/people", api.People)
	mux.HandleFunc("/api/chat", api.Chat)
	mux.Handle("/api/prompt", &PromptHandler{Office: office, Hub: h})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return h, fs, srv.URL
}

func TestMCPRoundTrip(t *testing.T) {
	hostKey := "host-key-0123456789abcdef"
	h, fs, url := mcpOffice(t, hostKey)
	keyFile := filepath.Join(t.TempDir(), "owner.key")
	os.WriteFile(keyFile, []byte(hostKey+"\n"), 0o600)

	peer := dialHub(t, url+"/ws")
	peer.send(map[string]any{"type": "join", "name": "ana", "x": 40, "y": 150})
	peer.until("room")

	lines := []string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":3,"method":"ping"}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"office_status","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"post_chat","arguments":{"text":"hi from claude"}}}`,
		`{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"read_chat","arguments":{"limit":5}}}`,
		`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"message_agent","arguments":{"agent":"juno","text":"run the tests"}}}`,
		`{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"message_agent","arguments":{"agent":"nobody","text":"x"}}}`,
		`{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"read_chat","arguments":{"channel":"dm"}}}`,
		`{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"no_such_tool"}}`,
		`{"jsonrpc":"2.0","id":11,"method":"resources/list"}`,
		`not json`,
		`{"jsonrpc":"2.0","id":"s","method":"tools/call","params":{"name":"list_people"}}`,
	}
	var out, errOut bytes.Buffer
	code := runMCP([]string{"--office", url, "--key-file", keyFile}, strings.NewReader(strings.Join(lines, "\n")+"\n"), &out, &errOut)
	if code != 0 {
		t.Fatalf("exit %d: %s", code, errOut.String())
	}
	if strings.Contains(out.String(), hostKey) || strings.Contains(errOut.String(), hostKey) {
		t.Fatal("the owner key leaked into the output")
	}

	byID := map[string]map[string]any{}
	for _, l := range strings.Split(strings.TrimSpace(out.String()), "\n") {
		var m map[string]any
		if err := json.Unmarshal([]byte(l), &m); err != nil {
			t.Fatalf("bad line %q: %v", l, err)
		}
		if m["jsonrpc"] != "2.0" {
			t.Errorf("jsonrpc = %v", m["jsonrpc"])
		}
		id, _ := json.Marshal(m["id"])
		byID[string(id)] = m
	}
	if len(byID) != 13 { // 14 lines, minus one notification
		t.Errorf("got %d replies: %s", len(byID), out.String())
	}
	result := func(id string) map[string]any {
		t.Helper()
		r, _ := byID[id]["result"].(map[string]any)
		if r == nil {
			t.Fatalf("no result for %s: %v", id, byID[id])
		}
		return r
	}
	tool := func(id string) (string, bool) {
		t.Helper()
		r := result(id)
		c := r["content"].([]any)[0].(map[string]any)
		if c["type"] != "text" {
			t.Errorf("content type = %v", c["type"])
		}
		return c["text"].(string), r["isError"] == true
	}
	errCode := func(id string) float64 {
		e, _ := byID[id]["error"].(map[string]any)
		if e == nil {
			return 0
		}
		return e["code"].(float64)
	}

	if init := result("1"); init["protocolVersion"] != "2025-06-18" || init["capabilities"].(map[string]any)["tools"] == nil {
		t.Errorf("initialize = %v", init)
	}
	var names []string
	for _, x := range result("2")["tools"].([]any) {
		tl := x.(map[string]any)
		names = append(names, tl["name"].(string))
		if tl["inputSchema"].(map[string]any)["type"] != "object" {
			t.Errorf("%s schema = %v", tl["name"], tl["inputSchema"])
		}
	}
	if got := strings.Join(names, ","); got != "office_status,list_agents,list_people,read_chat,post_chat,message_agent" {
		t.Errorf("tools = %s", got)
	}
	result("3")
	if text, isErr := tool("4"); isErr || !strings.Contains(text, "Juno") || !strings.Contains(text, "fix the login bug") ||
		!strings.Contains(text, "owner vaanya") || !strings.Contains(text, "ana (active, Huddle A)") {
		t.Errorf("office_status = %q", text)
	}
	if text, isErr := tool("5"); isErr || !strings.Contains(text, "vaanya (agent)") {
		t.Errorf("post_chat = %q", text)
	}
	if hist := h.ChatHistory(); len(hist) != 1 || hist[0].Text != "hi from claude" || hist[0].Name != "vaanya (agent)" {
		t.Errorf("history = %v", hist)
	}
	if text, isErr := tool("6"); isErr || !strings.Contains(text, "vaanya (agent): hi from claude") {
		t.Errorf("read_chat = %q", text)
	}
	if text, isErr := tool("7"); isErr || text != "Sent to Juno." {
		t.Errorf("message_agent = %q", text)
	}
	fs.mu.Lock()
	if len(fs.sent) != 1 || fs.sent[0] != "a: run the tests" {
		t.Errorf("sent = %v", fs.sent)
	}
	fs.mu.Unlock()
	if text, isErr := tool("8"); !isErr || !strings.Contains(text, "no agent named") {
		t.Errorf("unknown agent = %q %v", text, isErr)
	}
	if text, isErr := tool("9"); !isErr || !strings.Contains(text, "400") {
		t.Errorf("dm channel = %q %v", text, isErr)
	}
	if c := errCode("10"); c != -32602 {
		t.Errorf("unknown tool code = %v", c)
	}
	if c := errCode("11"); c != -32601 {
		t.Errorf("unknown method code = %v", c)
	}
	if c := errCode("null"); c != -32700 {
		t.Errorf("parse error code = %v", c)
	}
	if text, isErr := tool(`"s"`); isErr || !strings.Contains(text, "ana") {
		t.Errorf("list_people = %q", text)
	}
}

func TestMCPWithoutKey(t *testing.T) {
	_, fs, url := mcpOffice(t, "host-key-0123456789abcdef")
	in := `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"message_agent","arguments":{"agent":"Juno","text":"hi"}}}` + "\n"
	var out, errOut bytes.Buffer
	runMCP([]string{"--office", url, "--key-file", filepath.Join(t.TempDir(), "missing.key")}, strings.NewReader(in), &out, &errOut)
	if !strings.Contains(out.String(), `"isError":true`) || !strings.Contains(out.String(), "no owner key") {
		t.Errorf("reply = %s", out.String())
	}
	if len(fs.sent) != 0 {
		t.Errorf("sent without a key: %v", fs.sent)
	}
}

func TestFindAgent(t *testing.T) {
	bots := []BotView{{ID: "a", Name: "Juno"}, {ID: "x1.a", Name: "Nova"}, {ID: "x2.a", Name: "nova"}}
	if b, err := findAgent(bots, "JUNO"); err != nil || b.ID != "a" {
		t.Errorf("by name: %v %v", b, err)
	}
	if b, err := findAgent(bots, "x2.a"); err != nil || b.Name != "nova" {
		t.Errorf("by id: %v %v", b, err)
	}
	if _, err := findAgent(bots, "nova"); err == nil || !strings.Contains(err.Error(), "x1.a, x2.a") {
		t.Errorf("ambiguous: %v", err)
	}
}
