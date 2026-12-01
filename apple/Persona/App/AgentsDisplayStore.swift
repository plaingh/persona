import Foundation
import Observation
import PersonaWire

/// Per-hub Agents display settings (`GET`/`PUT /api/v1/agents/display-settings`).
/// Keeps `use_herdr_tab_name` and `hide_agent_introduced_unread` fetched, synced, and cached in `StateCache`
/// (off/hidden on older hubs that omit a field or return 404). Mirrors web `web/src/lib/agents-display.ts` and
/// Android `AgentsPreferences`.
@Observable @MainActor
final class AgentsDisplayStore {
    nonisolated struct Cached: Codable, Equatable, Sendable {
        var useHerdrTabName: Bool?
        var hideAgentIntroducedUnread: Bool? = nil
    }

    struct Deps {
        var api: () -> APIClient?
        var loadCache: () -> Cached? = { nil }
        var saveCache: (Cached?) -> Void = { _ in }
    }

    /// Last hub-acknowledged value of `use_herdr_tab_name`:
    /// - `nil`: not yet read or unsupported on this hub (older hub / 404 / omitted field); switch stays hidden and off.
    /// - `false` / `true`: supported and acknowledged by the hub.
    private(set) var useHerdrTabName: Bool? {
        didSet {
            if useHerdrTabName != oldValue {
                onChange?()
            }
        }
    }
    /// Last hub-acknowledged value of `hide_agent_introduced_unread`:
    /// - `nil`: not yet read or unsupported on this hub; switch and discovery hint stay hidden and off.
    /// - `false` / `true`: supported and acknowledged by the hub (default `false`).
    private(set) var hideAgentIntroducedUnread: Bool? {
        didSet {
            if hideAgentIntroducedUnread != oldValue {
                onChange?()
            }
        }
    }
    /// True while a `use_herdr_tab_name` PUT is in flight.
    private(set) var saving = false
    /// Last `use_herdr_tab_name` write error shown in Settings with Retry; cleared on next read/write.
    private(set) var error: String?
    /// Last requested `use_herdr_tab_name` value whose write failed, so Retry sends it again.
    private(set) var pendingSave: Bool?

    /// True while a `hide_agent_introduced_unread` PUT is in flight.
    private(set) var savingHideAgentIntroducedUnread = false
    /// Last `hide_agent_introduced_unread` write error shown in Settings with Retry.
    private(set) var hideAgentIntroducedUnreadError: String?
    /// Last requested `hide_agent_introduced_unread` value whose write failed, so Retry sends it again.
    private(set) var pendingHideAgentIntroducedUnreadSave: Bool?

    @ObservationIgnored private let deps: Deps
    @ObservationIgnored var onChange: (() -> Void)?
    /// Incremented on every write so a stale in-flight GET cannot overwrite a newer PUT.
    @ObservationIgnored private var revision = 0
    /// Collapses concurrent GETs into one in-flight task.
    @ObservationIgnored private var readingTask: Task<Void, Never>?

    init(deps: Deps) {
        self.deps = deps
        if let cached = deps.loadCache() {
            self.useHerdrTabName = cached.useHerdrTabName
            self.hideAgentIntroducedUnread = cached.hideAgentIntroducedUnread
        }
    }

    static func cacheName(_ group: String) -> String {
        group.isEmpty ? "agents-display" : "agents-display." + group
    }

    static func forget(group: String, in folder: URL? = nil) {
        StateCache.remove(cacheName(group), in: folder)
    }

    /// Refreshes from the hub (called on hello, refresh, and Settings › Agent appear).
    /// Stale reads cannot undo a save; 404/405/501 or omitted fields mark them unsupported (`nil`);
    /// transient offline/5xx errors preserve the last acknowledged cached values.
    func refresh() async {
        if saving || savingHideAgentIntroducedUnread { return }
        if let existing = readingTask {
            await existing.value
            return
        }
        let mine = revision
        let task = Task { @MainActor [weak self] in
            guard let self, let api = self.deps.api() else { return }
            do {
                let settings = try await api.agentsDisplaySettings()
                guard mine == self.revision else { return }
                self.applyAcknowledged(
                    useHerdrTabName: settings.useHerdrTabName,
                    hideAgentIntroducedUnread: settings.hideAgentIntroducedUnread
                )
                if self.pendingSave == nil { self.error = nil }
                if self.pendingHideAgentIntroducedUnreadSave == nil { self.hideAgentIntroducedUnreadError = nil }
            } catch let apiError as APIError where apiError.status == 404 || apiError.status == 405 || apiError.status == 501 {
                guard mine == self.revision else { return }
                self.applyAcknowledged(useHerdrTabName: nil, hideAgentIntroducedUnread: nil)
            } catch {
                // Offline or transient hub failure: keep the last acknowledged values.
            }
        }
        readingTask = task
        await task.value
        if readingTask == task { readingTask = nil }
    }

    /// Saves `use_herdr_tab_name` to the hub (`PUT /api/v1/agents/display-settings`).
    /// Only updates `useHerdrTabName` after the hub acknowledges the write; failures keep the last
    /// acknowledged value and record `error` + `pendingSave` for Retry.
    @discardableResult
    func setUseHerdrTabName(_ enabled: Bool) async -> Bool {
        guard !saving else { return false }
        guard let api = deps.api() else {
            error = String(localized: "Not connected to the hub yet")
            pendingSave = enabled
            return false
        }
        revision &+= 1
        let mine = revision
        saving = true
        pendingSave = enabled
        error = nil
        defer { if mine == revision { saving = false } }
        do {
            let acknowledged = try await api.setAgentsUseHerdrTabName(enabled)
            guard mine == revision else { return false }
            applyAcknowledged(
                useHerdrTabName: acknowledged.useHerdrTabName,
                hideAgentIntroducedUnread: acknowledged.hideAgentIntroducedUnread ?? hideAgentIntroducedUnread
            )
            pendingSave = nil
            error = nil
            return true
        } catch {
            guard mine == revision else { return false }
            if !error.isCancellation {
                self.error = error.shown ?? error.localizedDescription
            }
            return false
        }
    }

    /// Saves `hide_agent_introduced_unread` to the hub (`PUT /api/v1/agents/display-settings`).
    /// Only updates `hideAgentIntroducedUnread` after the hub acknowledges the write.
    @discardableResult
    func setHideAgentIntroducedUnread(_ enabled: Bool) async -> Bool {
        guard !savingHideAgentIntroducedUnread else { return false }
        guard let api = deps.api() else {
            hideAgentIntroducedUnreadError = String(localized: "Not connected to the hub yet")
            pendingHideAgentIntroducedUnreadSave = enabled
            return false
        }
        revision &+= 1
        let mine = revision
        savingHideAgentIntroducedUnread = true
        pendingHideAgentIntroducedUnreadSave = enabled
        hideAgentIntroducedUnreadError = nil
        defer { if mine == revision { savingHideAgentIntroducedUnread = false } }
        do {
            let acknowledged = try await api.setAgentsHideAgentIntroducedUnread(enabled)
            guard mine == revision else { return false }
            applyAcknowledged(
                useHerdrTabName: acknowledged.useHerdrTabName ?? useHerdrTabName,
                hideAgentIntroducedUnread: acknowledged.hideAgentIntroducedUnread
            )
            pendingHideAgentIntroducedUnreadSave = nil
            hideAgentIntroducedUnreadError = nil
            return true
        } catch {
            guard mine == revision else { return false }
            if !error.isCancellation {
                self.hideAgentIntroducedUnreadError = error.shown ?? error.localizedDescription
            }
            return false
        }
    }

    func retry() async {
        if let pendingSave {
            await setUseHerdrTabName(pendingSave)
        } else {
            await refresh()
        }
    }

    func retryHideAgentIntroducedUnread() async {
        if let pending = pendingHideAgentIntroducedUnreadSave {
            await setHideAgentIntroducedUnread(pending)
        } else {
            await refresh()
        }
    }

    private func applyAcknowledged(useHerdrTabName nextTab: Bool?, hideAgentIntroducedUnread nextHide: Bool?) {
        if useHerdrTabName != nextTab {
            useHerdrTabName = nextTab
        }
        if hideAgentIntroducedUnread != nextHide {
            hideAgentIntroducedUnread = nextHide
        }
        if nextTab != nil || nextHide != nil {
            deps.saveCache(Cached(useHerdrTabName: nextTab, hideAgentIntroducedUnread: nextHide))
        } else {
            deps.saveCache(nil)
        }
    }
}
