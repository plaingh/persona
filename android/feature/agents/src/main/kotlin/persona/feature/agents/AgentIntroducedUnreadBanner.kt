package persona.feature.agents

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import persona.core.designsystem.JCard
import persona.core.designsystem.JIconButton
import persona.core.designsystem.JRow
import persona.core.designsystem.PersonaTheme
import persona.core.designsystem.Tokens
import persona.core.designsystem.icons.PersonaIcons

/**
 * In-context Unread ("Done, not seen yet") control for Agent-introduced sessions:
 * - When quiet mode is OFF (default) and supported by the hub, shows a dismissible one-click tip.
 * - When quiet mode is ON, shows an inline toggle to reveal or re-hide hidden sessions per visit.
 */
@Composable
internal fun AgentIntroducedUnreadBanner(
    count: Int,
    quietEnabled: Boolean,
    quietSupported: Boolean,
    hintDismissed: Boolean,
    showing: Boolean,
    onToggleShowing: () -> Unit,
    onEnableQuiet: () -> Unit,
    onDismissHint: () -> Unit,
) {
    if (count <= 0) return
    if (quietEnabled) {
        val label = if (showing) {
            pluralStringResource(R.plurals.agents_agent_introduced_unread_shown, count, count)
        } else {
            pluralStringResource(R.plurals.agents_agent_introduced_unread_hidden, count, count)
        }
        val action = stringResource(if (showing) R.string.agents_agent_introduced_unread_hide else R.string.agents_agent_introduced_unread_show)
        JRow(
            label,
            leadingIcon = PersonaIcons.filter,
            value = action,
            chevron = false,
            modifier = Modifier.testTag("unread-agent-introduced-filter"),
            onClick = onToggleShowing,
        )
    } else if (quietSupported && !hintDismissed) {
        val hintText = pluralStringResource(R.plurals.agents_agent_introduced_unread_hint, count, count)
        JCard(
            modifier = Modifier
                .padding(horizontal = Tokens.Space.l, vertical = Tokens.Space.xs)
                .testTag("unread-agent-introduced-hint"),
            padding = Tokens.Space.m,
        ) {
            Row(verticalAlignment = Alignment.Top) {
                Text(
                    text = hintText,
                    style = PersonaTheme.type.caption,
                    color = PersonaTheme.palette.ink3,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(Tokens.Space.s))
                JIconButton(
                    PersonaIcons.close,
                    stringResource(R.string.agents_agent_introduced_unread_dismiss),
                    onDismissHint,
                    modifier = Modifier.testTag("unread-agent-introduced-dismiss"),
                )
            }
            Spacer(Modifier.height(Tokens.Space.xs))
            JRow(
                title = stringResource(R.string.agents_agent_introduced_unread_enable),
                chevron = false,
                modifier = Modifier.testTag("unread-agent-introduced-enable"),
                onClick = onEnableQuiet,
            )
        }
    }
}
