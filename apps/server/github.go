package main

import (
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

// RepoActor is one recent contributor, shown as a visitor in the repo corner.
type RepoActor struct {
	Login  string `json:"login"`
	Avatar string `json:"avatar"`
	Action string `json:"action"` // short: "merged #9722"
	Title  string `json:"title"`  // PR / issue title or branch, may be ""
	URL    string `json:"url"`
	At     int64  `json:"at"` // unix ms
	Bot    bool   `json:"bot"`
}

type ghEvent struct {
	Type  string `json:"type"`
	Actor struct {
		Login  string `json:"login"`
		Avatar string `json:"avatar_url"`
	} `json:"actor"`
	Payload   json.RawMessage `json:"payload"`
	CreatedAt time.Time       `json:"created_at"`
}

type ghItem struct {
	Number  int    `json:"number"`
	Title   string `json:"title"`
	HTMLURL string `json:"html_url"`
	Merged  bool   `json:"merged"`
}

// SummarizeEvents turns GitHub repo events into one entry per person (their
// latest action), newest first, at most max.
func SummarizeEvents(repo string, events []ghEvent, max int) []RepoActor {
	repoURL := "https://github.com/" + repo
	seen := map[string]bool{}
	var out []RepoActor
	for _, e := range events {
		login := e.Actor.Login
		if login == "" || seen[login] {
			continue
		}
		var p struct {
			Action      string  `json:"action"`
			Ref         string  `json:"ref"`
			RefType     string  `json:"ref_type"`
			Size        int     `json:"size"`
			Commits     []any   `json:"commits"`
			PullRequest *ghItem `json:"pull_request"`
			Issue       *ghItem `json:"issue"`
			Release     *struct {
				TagName string `json:"tag_name"`
				HTMLURL string `json:"html_url"`
			} `json:"release"`
		}
		json.Unmarshal(e.Payload, &p)
		a := RepoActor{Login: login, Avatar: e.Actor.Avatar, URL: repoURL, At: e.CreatedAt.UnixMilli(), Bot: strings.HasSuffix(login, "[bot]")}
		item := func(it *ghItem) {
			if it != nil {
				a.Title, a.URL = it.Title, it.HTMLURL
			}
		}
		switch e.Type {
		case "PushEvent":
			n := p.Size
			if n == 0 {
				n = len(p.Commits)
			}
			branch := strings.TrimPrefix(p.Ref, "refs/heads/")
			if n == 1 {
				a.Action = "pushed 1 commit"
			} else {
				a.Action = fmt.Sprintf("pushed %d commits", n)
			}
			a.Title = branch
			if branch != "" {
				a.URL = repoURL + "/commits/" + branch
			}
		case "PullRequestEvent":
			if p.PullRequest == nil {
				continue
			}
			verb := p.Action
			if p.Action == "closed" && p.PullRequest.Merged {
				verb = "merged"
			}
			if verb != "opened" && verb != "closed" && verb != "merged" && verb != "reopened" {
				continue
			}
			a.Action = fmt.Sprintf("%s PR #%d", verb, p.PullRequest.Number)
			item(p.PullRequest)
		case "PullRequestReviewEvent", "PullRequestReviewCommentEvent":
			if p.PullRequest == nil {
				continue
			}
			a.Action = fmt.Sprintf("reviewed #%d", p.PullRequest.Number)
			item(p.PullRequest)
		case "IssuesEvent":
			if p.Issue == nil || (p.Action != "opened" && p.Action != "closed" && p.Action != "reopened") {
				continue
			}
			a.Action = fmt.Sprintf("%s issue #%d", p.Action, p.Issue.Number)
			item(p.Issue)
		case "IssueCommentEvent":
			if p.Issue == nil {
				continue
			}
			a.Action = fmt.Sprintf("commented on #%d", p.Issue.Number)
			item(p.Issue)
		case "CreateEvent":
			if p.RefType != "branch" && p.RefType != "tag" {
				continue
			}
			a.Action = "created " + p.RefType
			a.Title = p.Ref
		case "ReleaseEvent":
			if p.Release == nil {
				continue
			}
			a.Action = "released " + p.Release.TagName
			a.URL = p.Release.HTMLURL
		case "WatchEvent":
			a.Action = "starred the repo"
		case "ForkEvent":
			a.Action = "forked the repo"
		default:
			continue // unknown event types are skipped
		}
		a.Title = clipRunes(strings.TrimSpace(a.Title), 60)
		seen[login] = true
		out = append(out, a)
		if len(out) >= max {
			break
		}
	}
	return out
}

// RepoFeed polls a public repo's events. It uses ETags, so an unchanged feed
// costs nothing against GitHub's rate limit. GITHUB_TOKEN is optional.
type RepoFeed struct {
	Repo    string
	Token   string
	BaseURL string // tests point this at a fake server
	Client  *http.Client
	mu      sync.Mutex
	actors  []RepoActor
	etag    string
}

func (f *RepoFeed) Actors() []RepoActor {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]RepoActor(nil), f.actors...)
}

// Poll fetches once; changed reports whether the actor list changed.
func (f *RepoFeed) Poll(ctx context.Context) (changed bool, err error) {
	base := f.BaseURL
	if base == "" {
		base = "https://api.github.com"
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, base+"/repos/"+f.Repo+"/events?per_page=60", nil)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "coworking-space")
	if f.Token != "" {
		req.Header.Set("Authorization", "Bearer "+f.Token)
	}
	f.mu.Lock()
	if f.etag != "" {
		req.Header.Set("If-None-Match", f.etag)
	}
	f.mu.Unlock()
	client := f.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotModified {
		return false, nil
	}
	if resp.StatusCode != 200 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 200))
		return false, fmt.Errorf("GitHub %d: %s", resp.StatusCode, strings.TrimSpace(string(b)))
	}
	var events []ghEvent
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&events); err != nil {
		return false, err
	}
	actors := SummarizeEvents(f.Repo, events, 10)
	f.mu.Lock()
	defer f.mu.Unlock()
	f.etag = resp.Header.Get("ETag")
	old, _ := json.Marshal(f.actors)
	now, _ := json.Marshal(actors)
	f.actors = actors
	return string(old) != string(now), nil
}

func (f *RepoFeed) Run(ctx context.Context, every time.Duration, onChange func()) {
	for {
		changed, err := f.Poll(ctx)
		if err != nil {
			log.Printf("repo feed: %v", err)
		} else if changed {
			onChange()
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(every):
		}
	}
}
