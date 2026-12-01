import SwiftUI

/// In-context control rendered inside Agents › Unread when agent-introduced unread sessions exist:
/// - When `hide_agent_introduced_unread` is OFF (default) and supported by the hub, displays a dismissible
///   one-click discovery tip to turn on quiet mode.
/// - When `hide_agent_introduced_unread` is ON, displays an inline filter toggle to temporarily reveal or re-hide
///   agent-introduced sessions for this visit without changing the saved setting.
struct AgentIntroducedUnreadSection: View {
    @Environment(AppModel.self) private var model
    let count: Int
    @Binding var showing: Bool
    let selectedHub: String?
    let compact: Bool
    let floating: Bool

    @AppStorage("agents.agentIntroducedUnreadHintDismissed") private var hintDismissed = false

    private var activeStore: AgentsDisplayStore? {
        guard !model.isDemo else { return nil }
        if let selectedHub {
            return model.link(selectedHub)?.agentsDisplay
        }
        return model.hub?.agentsDisplay
    }

    private var anyHiding: Bool {
        if let selectedHub {
            return model.hideAgentIntroducedUnreadGroups.contains(selectedHub)
        }
        return !model.hideAgentIntroducedUnreadGroups.isEmpty
    }

    var body: some View {
        if count > 0 {
            if anyHiding {
                Section {
                    HStack(spacing: Theme.Space.s) {
                        ThemedIcon(Theme.Icon.filter)
                            .font(compact ? CompactList.meta : Theme.Font.caption)
                            .foregroundStyle(.secondary)
                        Text(showing
                             ? String(localized: "Showing \(count) agent-introduced")
                             : String(localized: "\(count) agent-introduced hidden"))
                            .font(compact ? CompactList.meta : Theme.Font.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                        Spacer()
                        Button(showing ? String(localized: "Hide") : String(localized: "Show")) {
                            Haptics.tap()
                            withAnimation(Theme.Motion.standard) { showing.toggle() }
                        }
                        .font(compact ? CompactList.metaStrong : Theme.Font.caption.weight(.medium))
                        .buttonStyle(.plain)
                        .foregroundStyle(Theme.accent)
                        .accessibilityIdentifier("agents.unreadAgentIntroducedFilter")
                    }
                    .padding(floating ? Theme.Space.m : 0)
                    .modifier(FloatingCardWrap(floating: floating))
                }
                .listRowInsets(compact ? CompactList.rowInsets : floating ? EdgeInsets(top: Theme.Space.xs, leading: Theme.Space.page, bottom: Theme.Space.xs, trailing: Theme.Space.page) : nil)
                .listRowBackground(floating ? Color.clear : nil)
                .listRowSeparator(floating ? .hidden : .automatic)
            } else if let store = activeStore, store.hideAgentIntroducedUnread == false, !hintDismissed {
                Section {
                    VStack(alignment: .leading, spacing: Theme.Space.xs) {
                        HStack(alignment: .top, spacing: Theme.Space.s) {
                            Text(String(localized: "\(count) unread sessions were started by Agents."))
                                .font(compact ? CompactList.meta : Theme.Font.caption)
                                .foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                            Spacer(minLength: Theme.Space.xs)
                            Button {
                                Haptics.tap()
                                withAnimation(Theme.Motion.standard) { hintDismissed = true }
                            } label: {
                                ThemedIcon(Theme.Icon.close)
                                    .font(Theme.Font.caption)
                                    .foregroundStyle(.tertiary)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(String(localized: "Dismiss tip"))
                            .accessibilityIdentifier("agents.unreadAgentIntroducedDismiss")
                        }
                        Button {
                            Haptics.tap()
                            Task { await store.setHideAgentIntroducedUnread(true) }
                        } label: {
                            Text(String(localized: "Quiet in Unread"))
                                .font(compact ? CompactList.metaStrong : Theme.Font.caption.weight(.medium))
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(Theme.accent)
                        .disabled(store.savingHideAgentIntroducedUnread)
                        .accessibilityIdentifier("agents.unreadAgentIntroducedEnable")
                    }
                    .padding(floating ? Theme.Space.m : 0)
                    .modifier(FloatingCardWrap(floating: floating))
                }
                .listRowInsets(compact ? CompactList.rowInsets : floating ? EdgeInsets(top: Theme.Space.xs, leading: Theme.Space.page, bottom: Theme.Space.xs, trailing: Theme.Space.page) : nil)
                .listRowBackground(floating ? Color.clear : nil)
                .listRowSeparator(floating ? .hidden : .automatic)
            }
        }
    }
}

private struct FloatingCardWrap: ViewModifier {
    let floating: Bool
    func body(content: Content) -> some View {
        if floating {
            content.card(padding: 0)
        } else {
            content
        }
    }
}
