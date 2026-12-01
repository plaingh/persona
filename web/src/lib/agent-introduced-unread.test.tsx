// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../i18n";
import {
  agentIntroducedUnreadCount,
  applyFilter,
  filterCounts,
  isAgentIntroduced,
  matchesFilter,
} from "./agent-filter";
import {
  refreshAgentsDisplay,
  resetAgentsDisplay,
  seedAgentsDisplay,
  useAgentIntroducedUnreadSupported,
  useHideAgentIntroducedUnread,
} from "./agents-display";
import { homeOverview } from "./herdr-tree";
import { runtimeIdentity } from "./runtime-list";
import { heldCounts, type SeenMarks } from "./seen-outbox";
import type { ListCounts } from "./session-list";
import { boundedCounts, stateCounts } from "./sessions";
import type { Session } from "./types";
import {
  AgentIntroducedUnreadControl,
  resetAgentIntroducedUnreadHintDismissed,
} from "../views/agents/AgentIntroducedUnreadControl";
import { AgentsDisplayRow } from "../views/settings/AgentsDisplayRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const noMutes = { spaces: [], sessions: [] };

function makeSession(id: string, extra: Partial<Session> = {}): Session {
  return {
    machine_id: "m1",
    session_id: id,
    title: id,
    cwd: "/work/app",
    status: "idle",
    state: "idle",
    agent: "codex",
    started_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:10:00Z",
    ...extra,
  };
}

describe("agent-introduced unread filtering and counts", () => {
  const userUnread = makeSession("u1", { state: "unread", updated_at: "2026-12-01T10:10:00Z" });
  const agentUnread = makeSession("a1", { state: "unread", agent_introduced: true, updated_at: "2026-12-01T10:11:00Z" });
  const subUnread = makeSession("sub1", { state: "unread", is_subagent: true, updated_at: "2026-12-01T10:12:00Z" });
  const agentNeeds = makeSession("a-needs", { state: "needs_you", agent_introduced: true, updated_at: "2026-12-01T10:13:00Z" });
  const all = [userUnread, agentUnread, subUnread, agentNeeds];

  it("keeps default behavior unchanged when hideAgentIntroducedUnread is false", () => {
    expect(isAgentIntroduced(userUnread)).toBe(false);
    expect(isAgentIntroduced(agentUnread)).toBe(true);
    expect(isAgentIntroduced(subUnread)).toBe(true);

    expect(filterCounts(all, noMutes, false).unread).toBe(3);
    expect(agentIntroducedUnreadCount(all, noMutes)).toBe(2);
    expect(applyFilter(all, "unread", noMutes, new Set(), false).map((s) => s.session_id)).toEqual(["u1", "a1", "sub1"]);
    expect(stateCounts(all, [], false, false).unread).toBe(3);
  });

  it("hides agent-introduced sessions from Unread while preserving Needs you when enabled", () => {
    expect(matchesFilter(agentUnread, "unread", noMutes, true)).toBe(false);
    expect(matchesFilter(subUnread, "unread", noMutes, true)).toBe(false);
    expect(matchesFilter(userUnread, "unread", noMutes, true)).toBe(true);
    expect(matchesFilter(agentNeeds, "needs", noMutes, true)).toBe(true);

    const counts = filterCounts(all, noMutes, true);
    expect(counts.unread).toBe(1);
    expect(counts.needs).toBe(1);
    expect(applyFilter(all, "unread", noMutes, new Set(), true).map((s) => s.session_id)).toEqual(["u1"]);

    const sc = stateCounts(all, [], false, true);
    expect(sc.unread).toBe(1);
    expect(sc.needs).toBe(1);
  });

  it("subtracts agent_introduced_unread in boundedCounts and optimistic heldCounts", () => {
    const raw: ListCounts = {
      total: 4,
      machine: { m1: 4 },
      project: {},
      group: {},
      state: { unread: 3, needs_you: 1, working: 0, idle: 0 },
      agent_introduced_unread: 2,
      revision: "r1",
    };
    expect(boundedCounts(raw, false, false).unread).toBe(3);
    expect(boundedCounts(raw, false, true).unread).toBe(1);

    const now = Date.parse("2026-12-01T10:15:00Z");
    const marks: SeenMarks = {
      [runtimeIdentity(agentUnread)]: {
        seenBefore: 0,
        updatedBefore: Date.parse("2026-12-01T10:11:00Z"),
        markedAt: now,
        sentAt: now,
        route: "socket",
        answered: false,
      },
    };
    const held = heldCounts(raw, [userUnread, agentUnread], marks, now);
    expect(held.state.unread).toBe(2);
    expect(held.agent_introduced_unread).toBe(1);
  });

  it("filters Overview Unread tabs without suppressing Needs you tabs", () => {
    const off = homeOverview(all, [], { hideAgentIntroducedUnread: false });
    expect(off.groups.unread).toHaveLength(3);
    expect(off.unread).toHaveLength(3);
    expect(off.agentIntroducedUnread).toBe(2);

    const on = homeOverview(all, [], { hideAgentIntroducedUnread: true });
    expect(on.groups.unread.map((g) => g.lead.session_id)).toEqual(["u1"]);
    expect(on.groups.needs.map((g) => g.lead.session_id)).toEqual(["a-needs"]);
    expect(on.unread.map((s) => s.session_id)).toEqual(["u1"]);
    expect(on.agentIntroducedUnread).toBe(2);
  });
});

describe("AgentIntroducedUnreadControl and Settings › Agents toggle", () => {
  let hidePref: boolean | undefined;
  let requests: { method: string; body?: Record<string, unknown> }[];

  const json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

  beforeEach(() => {
    localStorage.clear();
    resetAgentsDisplay();
    resetAgentIntroducedUnreadHintDismissed();
    hidePref = false;
    requests = [];
    vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, body });
      if (typeof body?.hide_agent_introduced_unread === "boolean") {
        hidePref = body.hide_agent_introduced_unread;
      }
      return json({
        show_botmux: true,
        configured: true,
        ...(hidePref !== undefined ? { hide_agent_introduced_unread: hidePref } : {}),
      });
    }));
  });

  it("shows a dismissible discovery hint when off, enables in one click, and hides on older hubs", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);

    // Older hub without hide_agent_introduced_unread: no hint shown.
    seedAgentsDisplay({ show_botmux: true, configured: true });
    await act(async () => {
      root.render(<AgentIntroducedUnreadControl count={2} showing={false} onToggleShowing={() => {}} />);
    });
    expect(host.querySelector("[data-testid=unread-agent-introduced-hint]")).toBeNull();

    // Supporting hub with default false: shows hint and enables via PUT.
    await act(async () => {
      seedAgentsDisplay({ show_botmux: true, configured: true, hide_agent_introduced_unread: false });
      root.render(<AgentIntroducedUnreadControl count={2} showing={false} onToggleShowing={() => {}} />);
    });
    const enable = host.querySelector<HTMLButtonElement>("[data-testid=unread-agent-introduced-enable]");
    expect(enable).not.toBeNull();
    await act(async () => { enable!.click(); });
    expect(requests.at(-1)).toEqual({ method: "PUT", body: { hide_agent_introduced_unread: true } });

    // Once enabled, inline filter toggle appears instead of the hint.
    const filterRow = host.querySelector("[data-testid=unread-agent-introduced-filter]");
    expect(filterRow).not.toBeNull();
    expect(host.querySelector("[data-testid=unread-agent-introduced-hint]")).toBeNull();

    // Dismissing while off persists in localStorage and hides the hint.
    await act(async () => {
      seedAgentsDisplay({ show_botmux: true, configured: true, hide_agent_introduced_unread: false });
      root.render(<AgentIntroducedUnreadControl count={2} showing={false} onToggleShowing={() => {}} />);
    });
    const dismiss = host.querySelector<HTMLButtonElement>("[data-testid=unread-agent-introduced-dismiss]");
    expect(dismiss).not.toBeNull();
    await act(async () => { dismiss!.click(); });
    expect(host.querySelector("[data-testid=unread-agent-introduced-hint]")).toBeNull();

    await act(async () => { root.unmount(); });
  });

  it("toggles Settings › Agents switch and exposes hooks", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    function Probe() {
      return <span data-probe>{`${useAgentIntroducedUnreadSupported()}:${useHideAgentIntroducedUnread()}`}</span>;
    }
    await act(async () => {
      root.render(<><AgentsDisplayRow /><Probe /></>);
    });
    expect(host.querySelector("[data-probe]")?.textContent).toBe("true:false");
    const sw = [...host.querySelectorAll<HTMLButtonElement>("[role=switch]")]
      .find((b) => b.getAttribute("aria-label") === t("settings.hide_agent_introduced_unread"))!;
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await act(async () => { sw.click(); });
    expect(requests.at(-1)).toEqual({ method: "PUT", body: { hide_agent_introduced_unread: true } });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector("[data-probe]")?.textContent).toBe("true:true");

    hidePref = false;
    await act(refreshAgentsDisplay);
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await act(async () => { root.unmount(); });
  });
});
