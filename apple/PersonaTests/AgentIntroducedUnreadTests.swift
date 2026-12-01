import Foundation
import Testing
@testable import Persona
import PersonaWire

@MainActor
struct AgentIntroducedUnreadTests {
    private func decodeSession(_ id: String, state: String = "unread", group: String = "", extra: [String: Any] = [:]) throws -> Session {
        var fields: [String: Any] = [
            "machine_id": "mac",
            "session_id": id,
            "title": id,
            "cwd": "/work/app",
            "status": "idle",
            "state": state,
            "agent": "codex",
            "space_id": "space-1",
            "space_name": "app",
        ]
        for (k, v) in extra { fields[k] = v }
        var session = try JSON.decoder.decode(Session.self, from: JSONSerialization.data(withJSONObject: fields))
        session.group = group
        return session
    }

    @Test func wireDecodesAgentIntroducedAndListCounts() throws {
        let user = try decodeSession("u1")
        let agent = try decodeSession("a1", extra: ["agent_introduced": true])
        let sub = try decodeSession("s1", extra: ["is_subagent": true])

        #expect(user.agentIntroduced == nil)
        #expect(user.isAgentIntroduced == false)
        #expect(agent.agentIntroduced == true)
        #expect(agent.isAgentIntroduced == true)
        #expect(sub.isAgentIntroduced == true)

        let countsJSON = #"{"total":3,"machine":{"mac":3},"project":{},"group":{},"state":{"unread":3},"revision":"r1","agent_introduced_unread":2}"#
        let counts = try JSON.decoder.decode(SessionListCounts.self, from: Data(countsJSON.utf8))
        #expect(counts.agentIntroducedUnread == 2)

        var query = SessionListQuery(state: "unread")
        query.agentIntroduced = "0"
        #expect(query.wireParameters(hierarchy: true)["agent_introduced"] == "0")
    }

    @Test func projectionHidesAgentIntroducedUnreadOnlyWhenEnabledAndAllowsReveal() throws {
        let userUnread = try decodeSession("u1", state: "unread", group: "hub-a")
        let agentUnread = try decodeSession("a1", state: "unread", group: "hub-a", extra: ["agent_introduced": true])
        let agentNeeds = try decodeSession("a-needs", state: "needs_you", group: "hub-a", extra: ["agent_introduced": true])
        let otherHubAgent = try decodeSession("b1", state: "unread", group: "hub-b", extra: ["agent_introduced": true])
        let sessions = [userUnread, agentUnread, agentNeeds, otherHubAgent]

        // Default off: all 3 unread sessions visible, agentIntroducedUnreadCount still reported for discovery hint.
        var offSettings = AgentListProjection.Settings()
        offSettings.filter = .unread
        let off = AgentListProjection.build(.init(sessions: sessions, machines: [], settings: offSettings))
        #expect(off.agentIntroducedUnreadCount == 2)
        #expect(off.filterCounts[.unread] == 3)
        #expect(Set(off.filtered.map(\.sessionID)) == ["u1", "a1", "b1"])

        // Enabled for hub-a only: a1 hidden, b1 on hub-b still shown, a-needs stays in Needs You.
        var onSettings = AgentListProjection.Settings()
        onSettings.filter = .unread
        onSettings.hideAgentIntroducedUnreadGroups = ["hub-a"]
        let on = AgentListProjection.build(.init(sessions: sessions, machines: [], settings: onSettings))
        #expect(on.agentIntroducedUnreadCount == 2)
        #expect(on.filterCounts[.unread] == 2)
        #expect(on.filterCounts[.needsYou] == 1)
        #expect(Set(on.filtered.map(\.sessionID)) == ["u1", "b1"])

        // Per-visit reveal brings a1 back without turning off the hub setting.
        onSettings.revealAgentIntroducedUnread = true
        let revealed = AgentListProjection.build(.init(sessions: sessions, machines: [], settings: onSettings))
        #expect(revealed.filterCounts[.unread] == 3)
        #expect(Set(revealed.filtered.map(\.sessionID)) == ["u1", "a1", "b1"])
    }

    @Test func apiAndStoreSyncCacheAndRetryHideAgentIntroducedUnread() async throws {
        let hub = FakeHub()
        var failWrite = true
        var persisted: AgentsDisplayStore.Cached? = nil

        hub.on("GET", "/api/v1/agents/display-settings",
               json: #"{"show_botmux":true,"configured":true,"use_herdr_tab_name":false,"hide_agent_introduced_unread":false}"#)
        hub.on("PUT", "/api/v1/agents/display-settings") { req in
            let body = try #require(req.body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })
            #expect(body.count == 1 && (body["hide_agent_introduced_unread"] as? Bool) == true)
            if failWrite { throw APIError(status: 503, message: "Hub offline") }
            return Data(#"{"show_botmux":true,"configured":true,"use_herdr_tab_name":false,"hide_agent_introduced_unread":true}"#.utf8)
        }

        let store = AgentsDisplayStore(deps: .init(
            api: { hub.client },
            loadCache: { persisted },
            saveCache: { persisted = $0 }
        ))
        await store.refresh()
        #expect(store.hideAgentIntroducedUnread == false)
        #expect(persisted?.hideAgentIntroducedUnread == false)

        let failed = await store.setHideAgentIntroducedUnread(true)
        #expect(!failed)
        #expect(store.hideAgentIntroducedUnread == false)
        #expect(store.pendingHideAgentIntroducedUnreadSave == true)
        #expect(store.hideAgentIntroducedUnreadError != nil)

        failWrite = false
        await store.retryHideAgentIntroducedUnread()
        #expect(store.hideAgentIntroducedUnread == true)
        #expect(store.pendingHideAgentIntroducedUnreadSave == nil)
        #expect(store.hideAgentIntroducedUnreadError == nil)
        #expect(persisted?.hideAgentIntroducedUnread == true)
    }
}
