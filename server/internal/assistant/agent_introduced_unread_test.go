package assistant

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/nwverse/persona/server/internal/assistantwire"
	"github.com/nwverse/persona/server/internal/i18n"
	"github.com/nwverse/persona/server/internal/proto"
)

func TestBuildFleetHidesAgentIntroducedUnreadOnlyWhenEnabled(t *testing.T) {
	now := time.Now().UTC()
	userRow := proto.Session{MachineID: "m1", SessionID: "u1", State: proto.StateUnread, UpdatedAt: now}
	agentRow := proto.Session{MachineID: "m1", SessionID: "a1", State: proto.StateUnread, UpdatedAt: now}
	agentRow.SetAgentIntroduced(true)
	agentNeeds := proto.Session{MachineID: "m1", SessionID: "a2", State: proto.StateNeedsYou, PendingInteractions: 1, UpdatedAt: now}
	agentNeeds.SetAgentIntroduced(true)

	agents := []fleetInput{
		{Machine: "m1", Session: &userRow},
		{Machine: "m1", Session: &agentRow},
	}

	// Default OFF: both Unread rows count (no behavior change).
	off := fleetRound{}
	stOff := off.buildFleet(i18n.En, agents, nil)
	if stOff.Unread != 2 {
		t.Fatalf("default off: Unread = %d, want 2", stOff.Unread)
	}

	// Enabled ON: Agent-introduced Unread is excluded from Live Activity Unread count, user row stays.
	on := fleetRound{hideAgentIntroducedUnread: true}
	stOn := on.buildFleet(i18n.En, agents, nil)
	if stOn.Unread != 1 {
		t.Fatalf("opt-in on: Unread = %d, want 1", stOn.Unread)
	}

	// Needs you on an Agent-introduced session always remains counted.
	withNeeds := append(agents, fleetInput{Machine: "m1", Session: &agentNeeds})
	stNeeds := on.buildFleet(i18n.En, withNeeds, nil)
	if stNeeds.NeedsYou != 1 || stNeeds.Unread != 1 {
		t.Fatalf("opt-in on with needs_you: NeedsYou=%d Unread=%d, want 1 and 1", stNeeds.NeedsYou, stNeeds.Unread)
	}
}

func TestDecorateSubagentsStampsAgentIntroducedWithoutAllocForUserRows(t *testing.T) {
	s, _ := newQuietService(t)
	s.recordAgentIntroduced("m1", "a-task")
	userRow := proto.Session{SessionID: "u-manual", Status: proto.StatusDone}
	taskRow := proto.Session{SessionID: "a-task", Status: proto.StatusDone}
	creationRow := proto.Session{SessionID: "a-creation", Status: proto.StatusDone}
	creationRow.SetCreationID("todo_abc123")
	list := []proto.Session{userRow, taskRow, creationRow}
	s.decorateSubagents(context.Background(), "m1", list)
	if list[0].AgentIntroduced() || list[0].Hierarchy != nil {
		t.Fatalf("ordinary user row must stay untouched, got %+v", list[0].Hierarchy)
	}
	if !list[1].AgentIntroduced() {
		t.Fatal("recorded manager agent-introduced session must be marked")
	}
	if !list[2].AgentIntroduced() {
		t.Fatal("todo_ creation_id session must be marked agent-introduced")
	}
}

func TestAgentsDisplayHideAgentIntroducedUnreadEndpoint(t *testing.T) {
	st := &agentsDisplayStore{settingsBoardStore: newSettingsBoardStore()}
	s, _ := navigationService(t, st)
	call := func(method, body, role string) (int, agentsDisplay) {
		t.Helper()
		w := boardCall(s, method, "/api/v1/agents/display-settings", body, role)
		var got agentsDisplay
		_ = json.Unmarshal(w.Body.Bytes(), &got)
		return w.Code, got
	}

	// Defaults to false so fresh and upgraded installs keep existing behavior.
	if code, got := call("GET", "", roleAnswer); code != http.StatusOK || got.HideAgentIntroducedUnread {
		t.Fatalf("default GET: code=%d got=%+v", code, got)
	}
	if s.hideAgentIntroducedUnread(context.Background()) {
		t.Fatal("hideAgentIntroducedUnread must default to false")
	}
	if code, _ := call("PUT", `{"hide_agent_introduced_unread":true}`, roleAnswer); code != http.StatusForbidden {
		t.Fatalf("roleAnswer PUT: code=%d, want 403", code)
	}
	for _, bad := range []string{
		`{"hide_agent_introduced_unread":null}`,
		`{"hide_agent_introduced_unread":"true"}`,
		`{"hide_agent_introduced_unread":true,"show_botmux":false}`,
		`{"hide_agent_introduced_unread":true,"only_if_unset":true}`,
	} {
		if code, _ := call("PUT", bad, roleFull); code != http.StatusBadRequest {
			t.Fatalf("bad body %s: code=%d, want 400", bad, code)
		}
	}

	if code, got := call("PUT", `{"hide_agent_introduced_unread":true}`, roleFull); code != http.StatusOK || !got.HideAgentIntroducedUnread {
		t.Fatalf("enable PUT: code=%d got=%+v", code, got)
	}
	if !s.hideAgentIntroducedUnread(context.Background()) {
		t.Fatal("hideAgentIntroducedUnread should be true after PUT")
	}
	if code, got := call("PUT", `{"hide_agent_introduced_unread":false}`, roleFull); code != http.StatusOK || got.HideAgentIntroducedUnread {
		t.Fatalf("disable PUT: code=%d got=%+v", code, got)
	}
	if s.hideAgentIntroducedUnread(context.Background()) {
		t.Fatal("hideAgentIntroducedUnread should be false after disabling")
	}
}

func TestFinishedPushQuietAgentIntroducedUnread(t *testing.T) {
	runCase := func(t *testing.T, hideEnabled, agentIntroduced bool, turnError string, awaitsReply bool, wantPush bool) {
		t.Helper()
		ft := newFleetTestNoStore(t)
		fastDone(ft)
		ft.s.setHideAgentIntroducedUnreadCached(hideEnabled)

		work := proto.Session{
			SessionID: "s1",
			Title:     "Task",
			Cwd:       "/code/app",
			Agent:     "codex",
			Status:    proto.StatusWorking,
			PaneID:    "p1",
			UpdatedAt: time.Now(),
		}
		if agentIntroduced {
			work.SetAgentIntroduced(true)
		}
		done := work
		done.Status = proto.StatusDone
		done.LastText = "Finished work."
		done.TurnError = turnError
		done.AwaitsReply = awaitsReply
		if awaitsReply {
			done.Asks = "Proceed?"
		}

		ft.sessions("mac", work)
		ft.sessions("mac", done)

		wait := 150 * time.Millisecond
		if wantPush {
			wait = 2 * time.Second
		}
		got := ft.pushesOf(assistantwire.NotifyDone, 1, wait)
		if wantPush && len(got) != 1 {
			t.Fatalf("expected 1 NotifyDone push, got %d (%+v)", len(got), got)
		}
		if !wantPush && len(got) != 0 {
			t.Fatalf("expected normal Agent-introduced finish to be quiet, got %+v", got)
		}
	}

	t.Run("default off pushes agent-introduced finish", func(t *testing.T) {
		runCase(t, false, true, "", false, true)
	})
	t.Run("opt-in on suppresses normal agent-introduced finish", func(t *testing.T) {
		runCase(t, true, true, "", false, false)
	})
	t.Run("opt-in on keeps user-started finish pushed", func(t *testing.T) {
		runCase(t, true, false, "", false, true)
	})
	t.Run("opt-in on still pushes failed agent-introduced turn", func(t *testing.T) {
		runCase(t, true, true, "rate limited", false, true)
	})
	t.Run("opt-in on still pushes agent-introduced turn awaiting reply", func(t *testing.T) {
		runCase(t, true, true, "", true, true)
	})
}
