package persona.core.domain.sort

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import persona.core.contracts.Machine
import persona.core.contracts.Session

class AgentIntroducedUnreadTest {
    private fun row(id: String, state: String, agentIntroduced: Boolean = false, isSubagent: Boolean = false, machineId: String = "mac") =
        AgentSession(
            Session(
                machineId = machineId,
                sessionId = id,
                title = id,
                cwd = "/work/app",
                status = "idle",
                state = state,
                agent = "codex",
                agentIntroduced = agentIntroduced,
                isSubagent = isSubagent,
                updatedAt = "2026-12-01T10:00:00Z",
            )
        )

    @Test
    fun hidesAgentIntroducedFromUnreadOnlyWhenEnabledAndAllowsReveal() {
        val userUnread = row("u1", "unread")
        val agentUnread = row("a1", "unread", agentIntroduced = true)
        val agentNeeds = row("a-needs", "needs_you", agentIntroduced = true)
        val rows = listOf(userUnread, agentUnread, agentNeeds)
        val machines = listOf(Machine("mac", "Mac", online = true))

        assertFalse(userUnread.session.isAgentIntroduced)
        assertTrue(agentUnread.session.isAgentIntroduced)

        val off = buildAgentList(rows, machines, settings = AgentListSettings(grouping = AgentGrouping.State, quick = AgentQuickFilter.Unread))
        assertEquals(2, off.counts[AgentQuickFilter.Unread])
        assertEquals(1, off.agentIntroducedUnreadCount)
        assertEquals(listOf("a1", "u1"), off.groups.flatMap { it.rows }.map { it.session.sessionId }.sorted())

        val on = buildAgentList(
            rows,
            machines,
            settings = AgentListSettings(grouping = AgentGrouping.State, quick = AgentQuickFilter.Unread, hideAgentIntroducedUnread = true),
        )
        assertEquals(1, on.counts[AgentQuickFilter.Unread])
        assertEquals(1, on.counts[AgentQuickFilter.NeedsYou])
        assertEquals(1, on.agentIntroducedUnreadCount)
        assertEquals(listOf("u1"), on.groups.flatMap { it.rows }.map { it.session.sessionId })

        val revealed = buildAgentList(
            rows,
            machines,
            settings = AgentListSettings(
                grouping = AgentGrouping.State,
                quick = AgentQuickFilter.Unread,
                hideAgentIntroducedUnread = true,
                revealAgentIntroducedUnread = true,
            ),
        )
        assertEquals(2, revealed.counts[AgentQuickFilter.Unread])
        assertEquals(listOf("a1", "u1"), revealed.groups.flatMap { it.rows }.map { it.session.sessionId }.sorted())
    }
}
