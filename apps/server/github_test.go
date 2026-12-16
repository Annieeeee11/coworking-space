package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const sampleEvents = `[
 {"type":"PullRequestEvent","actor":{"login":"alice","avatar_url":"a.png"},"created_at":"2026-12-16T10:00:00Z",
  "payload":{"action":"closed","pull_request":{"number":9722,"title":"Fix flaky CI","html_url":"https://github.com/o/r/pull/9722","merged":true}}},
 {"type":"PushEvent","actor":{"login":"bob"},"created_at":"2026-12-16T09:00:00Z","payload":{"ref":"refs/heads/main","size":3}},
 {"type":"IssueCommentEvent","actor":{"login":"alice"},"created_at":"2026-12-16T08:00:00Z","payload":{"issue":{"number":1,"title":"old"}}},
 {"type":"GollumEvent","actor":{"login":"carol"},"created_at":"2026-12-16T07:00:00Z","payload":{}},
 {"type":"PullRequestEvent","actor":{"login":"dave"},"created_at":"2026-12-16T06:00:00Z","payload":{"action":"labeled","pull_request":{"number":5}}},
 {"type":"IssuesEvent","actor":{"login":"erin"},"created_at":"2026-12-16T05:00:00Z","payload":{"action":"opened","issue":{"number":77,"title":"Crash on start","html_url":"https://github.com/o/r/issues/77"}}},
 {"type":"PullRequestReviewEvent","actor":{"login":"dependabot[bot]"},"created_at":"2026-12-16T04:00:00Z","payload":{"pull_request":{"number":12,"title":"bump"}}},
 {"type":"ReleaseEvent","actor":{"login":"frank"},"created_at":"2026-12-16T03:00:00Z","payload":{"release":{"tag_name":"v0.9","html_url":"https://github.com/o/r/releases/v0.9"}}}
]`

func TestSummarizeEvents(t *testing.T) {
	var evs []ghEvent
	if err := json.Unmarshal([]byte(sampleEvents), &evs); err != nil {
		t.Fatal(err)
	}
	got := SummarizeEvents("o/r", evs, 10)
	var lines []string
	for _, a := range got {
		lines = append(lines, a.Login+": "+a.Action)
	}
	want := "alice: merged PR #9722|bob: pushed 3 commits|erin: opened issue #77|dependabot[bot]: reviewed #12|frank: released v0.9"
	if strings.Join(lines, "|") != want {
		t.Errorf("got  %s\nwant %s", strings.Join(lines, "|"), want)
	}
	if got[0].Title != "Fix flaky CI" || got[0].URL != "https://github.com/o/r/pull/9722" || got[0].Avatar != "a.png" {
		t.Errorf("alice = %+v", got[0])
	}
	if got[1].Title != "main" || !strings.HasSuffix(got[1].URL, "/commits/main") {
		t.Errorf("bob = %+v", got[1])
	}
	if !got[3].Bot || got[0].Bot {
		t.Error("bot flag")
	}
	if n := len(SummarizeEvents("o/r", evs, 2)); n != 2 {
		t.Errorf("max: %d", n)
	}
}

func TestRepoFeedETag(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path != "/repos/o/r/events" || r.Header.Get("User-Agent") == "" {
			t.Errorf("bad request %s", r.URL)
		}
		if r.Header.Get("If-None-Match") == `"v1"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", `"v1"`)
		w.Write([]byte(sampleEvents))
	}))
	defer srv.Close()
	f := &RepoFeed{Repo: "o/r", BaseURL: srv.URL}
	if ch, err := f.Poll(context.Background()); err != nil || !ch || len(f.Actors()) != 5 {
		t.Fatalf("first poll: changed=%v err=%v actors=%d", ch, err, len(f.Actors()))
	}
	if ch, err := f.Poll(context.Background()); err != nil || ch {
		t.Errorf("304 should be unchanged: %v %v", ch, err)
	}
	if calls != 2 || len(f.Actors()) != 5 {
		t.Errorf("calls=%d actors=%d", calls, len(f.Actors()))
	}
}
