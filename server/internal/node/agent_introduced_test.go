package node

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/nwverse/persona/server/internal/host"
	"github.com/nwverse/persona/server/internal/proto"
)

func TestAgentIntroducedByEnv(t *testing.T) {
	cases := []struct {
		name  string
		agent string
		ownID string
		env   map[string]string
		want  bool
	}{
		{name: "empty", agent: "claude", ownID: "s1", env: nil, want: false},
		{name: "claude own session id", agent: "claude", ownID: "s1", env: map[string]string{"CLAUDE_CODE_SESSION_ID": "s1"}, want: false},
		{name: "claude parent session id", agent: "claude", ownID: "s2", env: map[string]string{"CLAUDE_CODE_SESSION_ID": "s1"}, want: true},
		{name: "claude child marker", agent: "claude", ownID: "s2", env: map[string]string{"CLAUDE_CODE_CHILD_SESSION": "1"}, want: true},
		{name: "claude launched by codex", agent: "claude", ownID: "s2", env: map[string]string{"CODEX_THREAD_ID": "t1"}, want: true},
		{name: "codex launched by claude", agent: "codex", ownID: "t1", env: map[string]string{"CLAUDECODE": "1"}, want: true},
		{name: "codex own thread id", agent: "codex", ownID: "t1", env: map[string]string{"CODEX_THREAD_ID": "t1"}, want: false},
		{name: "codex parent thread id", agent: "codex", ownID: "t2", env: map[string]string{"CODEX_THREAD_ID": "t1"}, want: true},
		{name: "agy launched by codex", agent: agyAgent, ownID: "c1", env: map[string]string{"CODEX_THREAD_ID": "t1"}, want: true},
		{name: "agy own conv id", agent: agyAgent, ownID: "c1", env: map[string]string{agyConversationEnv: "c1"}, want: false},
		{name: "explicit persona flag", agent: "codex", ownID: "t1", env: map[string]string{"PERSONA_AGENT_INTRODUCED": "1"}, want: true},
		{name: "explicit persona flag false", agent: "codex", ownID: "t1", env: map[string]string{"PERSONA_AGENT_INTRODUCED": "0"}, want: false},
	}
	for _, tc := range cases {
		if got := agentIntroducedByEnv(tc.env, tc.agent, tc.ownID); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestCodexAgentCreatedThreadMarksAgentIntroduced(t *testing.T) {
	dir := t.TempDir()
	rollout := filepath.Join(dir, "rollout-agent.jsonl")
	line := `{"timestamp":"2026-11-28T00:00:00Z","type":"session_meta","payload":{"id":"t1","originator":"Codex Desktop","source":"vscode","thread_source":"agent_created_thread"}}` + "\n"
	if err := os.WriteFile(rollout, []byte(line), 0o600); err != nil {
		t.Fatal(err)
	}
	o := readCodexOrigin(rollout)
	if !o.agentCreated {
		t.Fatalf("expected agentCreated=true, got %+v", o)
	}
	if o.sub {
		t.Fatalf("agent_created_thread must not force IsSubagent, got %+v", o)
	}
	dbRow := codexAppThread{ID: "t2", Source: "vscode", Originator: "Codex Desktop", ThreadSource: "agent_created_thread"}
	if !dbRow.origin().agentCreated {
		t.Fatalf("expected DB row agentCreated=true, got %+v", dbRow.origin())
	}
	userRow := codexAppThread{ID: "t3", Source: "vscode", Originator: "Codex Desktop", ThreadSource: "user"}
	if userRow.origin().agentCreated || userRow.origin().sub {
		t.Fatalf("ordinary user row must not be marked agentCreated/sub: %+v", userRow.origin())
	}
}

func TestClaudeHeadDetectsSidechainAndAgentTeams(t *testing.T) {
	for _, tc := range []struct {
		name string
		line string
		want bool
	}{
		{"ordinary user", `{"type":"user","cwd":"/repo","isSidechain":false,"message":{"role":"user","content":"hi"}}`, false},
		{"sidechain", `{"type":"user","cwd":"/repo","isSidechain":true,"message":{"role":"user","content":"hi"}}`, true},
		{"team member", `{"type":"user","cwd":"/repo","teamName":"alpha","message":{"role":"user","content":"hi"}}`, true},
		{"named agent", `{"type":"user","cwd":"/repo","agentName":"reviewer","message":{"role":"user","content":"hi"}}`, true},
		{"empty team", `{"type":"user","cwd":"/repo","teamName":"","agentName":"","message":{"role":"user","content":"hi"}}`, false},
	} {
		_, _, got := parseTranscriptHeadBytes([]byte(tc.line + "\n"))
		if got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestHostChildrenSetsAgentIntroduced(t *testing.T) {
	list := []proto.Session{
		{SessionID: "parent", PaneID: "w1:p1"},
		{SessionID: "child", PaneID: "w1:p2"},
	}
	agents := map[string]host.Agent{
		"parent": {PaneID: "w1:p1"},
		"child":  {PaneID: "w1:p2", ParentPaneID: "w1:p1"},
	}
	linkHostChildren(list, agents)
	if list[0].AgentIntroduced() {
		t.Fatal("parent should not be marked agent_introduced")
	}
	if !list[1].AgentIntroduced() || list[1].ParentAgentID() != "parent" {
		t.Fatalf("child expected agent_introduced=true & parent=parent, got introduced=%v parent=%q", list[1].AgentIntroduced(), list[1].ParentAgentID())
	}
}

func TestListKeyIncludesAgentIntroduced(t *testing.T) {
	a := proto.Session{SessionID: "s1", Status: proto.StatusDone}
	b := a
	b.SetAgentIntroduced(true)
	if listKey([]proto.Session{a}) == listKey([]proto.Session{b}) {
		t.Fatal("listKey must change when agent_introduced toggles")
	}
}
