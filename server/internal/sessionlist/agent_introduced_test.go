package sessionlist

import (
	"net/url"
	"testing"
	"time"
)

func TestAgentIntroducedFilterAndCounts(t *testing.T) {
	idx := &Index{}
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	idx.Replace("m1", []Item{
		{ID: "m1/u1", Machine: "m1", State: "unread", UpdatedAt: now, Summary: "u1", Full: "u1"},
		{ID: "m1/a1", Machine: "m1", State: "unread", AgentIntroduced: true, UpdatedAt: now.Add(-time.Minute), Summary: "a1", Full: "a1"},
		{ID: "m1/a2", Machine: "m1", State: "needs_you", AgentIntroduced: true, UpdatedAt: now.Add(-2 * time.Minute), Summary: "a2", Full: "a2"},
	})

	opts, err := Parse(url.Values{"roots": {"1"}, "state": {"unread"}, "agent_introduced": {"0"}})
	if err != nil {
		t.Fatal(err)
	}
	page, err := idx.Query(opts)
	if err != nil {
		t.Fatal(err)
	}
	if page.Total != 1 || len(page.Sessions) != 1 || page.Sessions[0] != "u1" {
		t.Fatalf("agent_introduced=0 unread page = total %d sessions %v, want [u1]", page.Total, page.Sessions)
	}

	allCounts, err := idx.Counts(Options{Roots: true})
	if err != nil {
		t.Fatal(err)
	}
	if allCounts.State["unread"] != 2 || allCounts.AgentIntroducedUnread != 1 {
		t.Fatalf("counts = state.unread=%d agent_introduced_unread=%d, want 2 and 1",
			allCounts.State["unread"], allCounts.AgentIntroducedUnread)
	}
	if allCounts.State["needs_you"] != 1 {
		t.Fatalf("needs_you must always stay counted, got %d", allCounts.State["needs_you"])
	}
}
