import { useSyncExternalStore } from "react";
import { t } from "../../i18n";
import { saveAgentsDisplay, useAgentsDisplayEditable, useAgentIntroducedUnreadSupported, useHideAgentIntroducedUnread } from "../../lib/agents-display";
import { storedValue, storeValue, removeStoredValue } from "../../lib/compatibility";
import { Icon } from "../../ui/icons";

const HINT_DISMISSED_KEY = "persona.agentIntroducedUnreadHintDismissed";
const hintListeners = new Set<() => void>();
let hintDismissedFallback: boolean | null = null;

function readHintDismissed(): boolean {
  const raw = storedValue(HINT_DISMISSED_KEY);
  if (raw === "1") return true;
  if (raw === "0") return false;
  return hintDismissedFallback ?? false;
}

function subscribeHint(fn: () => void): () => void {
  hintListeners.add(fn);
  return () => { hintListeners.delete(fn); };
}

export function useAgentIntroducedUnreadHintDismissed(): boolean {
  return useSyncExternalStore(subscribeHint, readHintDismissed, readHintDismissed);
}

export function dismissAgentIntroducedUnreadHint(): void {
  hintDismissedFallback = true;
  storeValue(HINT_DISMISSED_KEY, "1");
  hintListeners.forEach((fn) => fn());
}

/** Tests: restore the discovery hint to undismissed state. */
export function resetAgentIntroducedUnreadHintDismissed(): void {
  hintDismissedFallback = null;
  removeStoredValue(HINT_DISMISSED_KEY);
  hintListeners.forEach((fn) => fn());
}

export interface AgentIntroducedUnreadControlProps {
  /** Number of unread sessions introduced by Agents in the current Unread scope. */
  count: number;
  /** Whether hidden agent-introduced sessions are temporarily revealed for this visit. */
  showing: boolean;
  /** Toggle temporary reveal while quiet mode is enabled. */
  onToggleShowing: () => void;
  /** Compact sidebar placement vs wider overview section placement. */
  variant?: "sidebar" | "overview";
}

/**
 * In-context control for the Unread ("Done, not seen yet") view:
 * - When the preference is OFF (default), shows a one-click dismissible discovery tip if agent-introduced unread sessions exist.
 * - When the preference is ON, shows an inline filter chip to temporarily reveal or re-hide those sessions without changing settings.
 */
export function AgentIntroducedUnreadControl({ count, showing, onToggleShowing, variant = "sidebar" }: AgentIntroducedUnreadControlProps) {
  const enabled = useHideAgentIntroducedUnread();
  const supported = useAgentIntroducedUnreadSupported();
  const editable = useAgentsDisplayEditable();
  const dismissed = useAgentIntroducedUnreadHintDismissed();

  if (count <= 0) return null;

  if (enabled) {
    const label = showing
      ? t(count === 1 ? "agents-unread.agent_introduced_unread_shown_one" : "agents-unread.agent_introduced_unread_shown_other", { count })
      : t(count === 1 ? "agents-unread.agent_introduced_unread_hidden_one" : "agents-unread.agent_introduced_unread_hidden_other", { count });
    const action = showing ? t("agents-unread.agent_introduced_unread_hide") : t("agents-unread.agent_introduced_unread_show");
    if (variant === "overview") {
      return (
        <button
          type="button"
          data-testid="unread-agent-introduced-filter"
          onClick={onToggleShowing}
          className="touch-hit inline-flex items-center gap-1.5 rounded-full bg-field px-2.5 py-1 text-xs text-ink-2 transition-colors hover:bg-hover hover:text-ink"
        >
          <Icon name="filter" size={11} stroke={2} className="shrink-0 text-ink-3" />
          <span className="truncate">{label}</span>
          <span className="font-medium text-accent-ink">{action}</span>
        </button>
      );
    }
    return (
      <div
        data-testid="unread-agent-introduced-filter"
        className="mt-1 flex items-center gap-1.5 rounded-[7px] bg-inset/70 px-2 py-1 text-xs text-ink-2"
      >
        <Icon name="filter" size={11} stroke={2} className="shrink-0 text-ink-3" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <button
          type="button"
          onClick={onToggleShowing}
          className="touch-hit relative z-10 shrink-0 whitespace-nowrap rounded-control px-1.5 py-0.5 text-xs font-medium text-accent-ink hover:bg-hover"
        >
          {action}
        </button>
      </div>
    );
  }

  if (!supported || dismissed) return null;

  const hintText = t(count === 1 ? "agents-unread.agent_introduced_unread_hint_one" : "agents-unread.agent_introduced_unread_hint_other", { count });
  return (
    <div
      data-testid="unread-agent-introduced-hint"
      className={variant === "overview"
        ? "mb-3 flex flex-wrap items-center gap-2 rounded-card bg-inset/70 px-3 py-2 text-xs text-ink-2 shadow-hairline"
        : "mt-1 flex items-start gap-1.5 rounded-[8px] bg-inset/70 px-2 py-1.5 text-xs leading-snug text-ink-2 shadow-hairline"}
    >
      <div className="min-w-0 flex-1">
        <p className="text-ink-2">{hintText}</p>
        <button
          type="button"
          data-testid="unread-agent-introduced-enable"
          disabled={!editable}
          onClick={() => void saveAgentsDisplay({ hide_agent_introduced_unread: true })}
          className="touch-hit relative z-10 mt-1 inline-flex items-center rounded-control bg-surface px-2 py-0.5 text-xs font-medium text-accent-ink shadow-btn hover:bg-hover disabled:opacity-50"
        >
          {t("agents-unread.agent_introduced_unread_enable")}
        </button>
      </div>
      <button
        type="button"
        data-testid="unread-agent-introduced-dismiss"
        aria-label={t("agents-unread.agent_introduced_unread_dismiss")}
        onClick={dismissAgentIntroducedUnreadHint}
        className="touch-hit relative z-10 flex size-5 shrink-0 items-center justify-center rounded-control text-ink-3 hover:bg-hover hover:text-ink"
      >
        <Icon name="x" size={11} stroke={2.2} />
      </button>
    </div>
  );
}

export default AgentIntroducedUnreadControl;
