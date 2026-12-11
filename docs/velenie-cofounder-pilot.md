# Velenie cofounder pilot

Cofounder → ARPEH browser chat → reviewed change → Infra redeploys the cofounder’s Telegram test bot. Telegram runs the bot under test; it is not an ARPEH chat interface.

## ARPEH on the Mac

- Run a separate ARPEH instance in a fresh Linux VM (a separate computer running on the Mac). Do not invite the cofounder to the existing owner board: the invite limits browser access, not what an agent’s shell can do as the board’s Mac user.
- Use clean board state and one workspace with one project, **Velenie Test**. Import only the reviewed test source. Do not share Mac folders, forward SSH credentials, copy provider sessions, or make owner-board or production management addresses reachable from the VM.
- Sign in with a dedicated pilot provider account and configure only that identity. Keep the owner's sign-ins out of the VM so the agent cannot fall back to them. Verify the first completed reply uses the pilot account before sending the invitation.
- Keep the VM’s owner listener private. Expose only its invite listener on a separate HTTPS address. Send the cofounder a named, one-time invite through a private channel.

## Test bot deploy

- Infra owns the separate bot identity, state, and deploy target. The Telegram token and deploy credentials stay with Infra, outside both ARPEH and chat. Leave the 1 GB production Velenie VPS untouched.
- The agent produces a reviewable patch or commit. Give it no write access to refs or workflows that can trigger a production deployment. Infra applies the approved revision to the test bot only.
- If automated redeploy is needed later, use an external action with one fixed test target, accepting only a verified test revision. The deploy identity must lack production access even if the action receives a bad request. Do not give the agent shell or SSH access to the deploy host.

## Inputs and first invite

| Needed | From |
| --- | --- |
| Sanitized test repository and branch, or source snapshot, plus an acceptance check for the bot | Velenie owner / Infra |
| Cofounder’s display name and a private way to deliver the invite | Owner |
| Provider and dedicated pilot sign-in, completed through the provider rather than pasted into chat | Pilot account holder |
| Guest HTTPS address for the isolated instance | Infra / ARPEH |
| Separate bot deploy target and who applies an approved revision | Infra |

Before sending the real invite, accept a throwaway invite from outside the Mac. Confirm it works once, signs in only to Velenie Test, and cannot reach owner settings or the owner board. Run a complete agent turn; check that the VM cannot reach the owner listeners or production management endpoints and has no host mounts, old provider profiles, or deploy credentials. Revoke the throwaway guest and confirm it loses access. Infra then verifies one reviewed revision reaches only the test bot.
