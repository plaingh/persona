use persona_core::sort::{project, Input};
use serde_json::json;

#[test]
fn unread_filter_respects_opt_in_hide_agent_introduced() {
    let make = |quick: &str, hide: bool| -> Input {
        serde_json::from_value(json!({
            "machines": [{"id": "m1", "name": "Studio", "online": true}],
            "interactions": [], "pins": {}, "mutes": {},
            "sessions": [
                {
                    "machine_id": "m1",
                    "session_id": "u1",
                    "state": "unread",
                    "updated_at": "2026-12-01T12:00:00Z",
                    "title": "User chat"
                },
                {
                    "machine_id": "m1",
                    "session_id": "a1",
                    "state": "unread",
                    "agent_introduced": true,
                    "updated_at": "2026-12-01T11:59:00Z",
                    "title": "Agent child"
                },
                {
                    "machine_id": "m1",
                    "session_id": "a2",
                    "state": "needs_you",
                    "agent_introduced": true,
                    "updated_at": "2026-12-01T11:58:00Z",
                    "title": "Agent needs approval"
                }
            ],
            "settings": {
                "grouping": "state",
                "quick": quick,
                "include_filter_counts": true,
                "hide_agent_introduced_unread": hide
            }
        }))
        .expect("input")
    };

    // Default OFF: both unread sessions shown and counted.
    let off = project(&make("unread", false));
    assert_eq!(off.counts.unread, 2);
    assert_eq!(off.counts.agent_introduced_unread, 1);
    assert_eq!(off.unread_shown, vec!["m1/u1", "m1/a1"]);

    // Opt-in ON: agent-introduced unread hidden from Unread and counts, while NeedsYou stays counted.
    let on = project(&make("unread", true));
    assert_eq!(on.counts.unread, 1);
    assert_eq!(on.counts.agent_introduced_unread, 1);
    assert_eq!(on.counts.needs_you, 1);
    assert_eq!(on.unread_shown, vec!["m1/u1"]);

    // NeedsYou quick filter still includes the agent-introduced session needing attention.
    let needs = project(&make("needsYou", true));
    assert_eq!(needs.groups.iter().flat_map(|g| g.rows.iter()).collect::<Vec<_>>(), vec!["m1/a2"]);
}
