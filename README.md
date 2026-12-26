# CyberShield Triage

![CyberShield emblem](public/brand.svg)

HLT-AG-30 is a local hackathon demo of human-approved cyber incident triage. Review the three sample incidents or submit an email or SMS. Each ticket includes evidence, a trusted response playbook, and a draft the reviewer can approve or reject.

## Run the demo

Requires Node.js 22.13 or later.

```powershell
npm ci
npm start
```

Open [the local console](http://127.0.0.1:3000). **Start demo session** works without API keys. The demo uses local rules, bundled playbooks, and SQLite. Create a local email account if you want to return to a saved workspace after sign-out. Local accounts do not verify mailbox ownership. Set `PORT` before starting if port 3000 is occupied.

SQLite saves accounts, tickets, drafts, and review decisions in the Git-ignored file `data/cybershield.sqlite`. The server creates the file on first run. Set `SQLITE_PATH` in `.env` to choose another location. Sign in with the same email and password after a restart to return to your workspace. An active demo session also resumes after restart with the same browser cookie. Use an email account if you want to return after sign-out or session expiration.

## Public deployment

The Railway configuration deploys the Node service from GitHub. In the Railway project, add public networking and attach one persistent volume at `/data` to the same service. The app uses Railway's HTTPS domain and writes SQLite to the mounted volume. Startup requires the volume and public domain, so a missing mount cannot silently become an ephemeral database. `/healthz` checks SQLite readiness. [Railway volumes](https://docs.railway.com/volumes)

The public demo starts with its own database of synthetic fixtures. It does not copy local tickets, accounts, credentials, or SQLite files. Email sign-in and mock drafting do not require API keys. Set `PUBLIC_ORIGIN` to an HTTPS origin when using a different reverse proxy. Outside Railway, point `SQLITE_PATH` at an absolute file path in the mounted persistent directory.

## Google sign-in

Create a Google OAuth **Web application** client and register `http://127.0.0.1:3000/auth/google/callback` as an authorized redirect URI. The origin and port must match the local console you open. For an OAuth app in testing, add your Google account as a test user. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` and restart. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect)

## Enable LLM drafting

Copy `.env.example` to `.env` in the project root if `.env` does not exist. Fill in `OPENAI_API_KEY`, save the file, and restart the app with `npm start`. Git ignores `.env`, and the server keeps the key out of the browser. Existing environment variables take precedence over the file. The app defaults to `gpt-6.1-terra`. Set `OPENAI_MODEL` to use another Responses API model that supports Structured Outputs. [OpenAI API setup](https://developers.openai.com/api/docs/quickstart)

On a pending ticket, click **Generate LLM draft**. This sends the selected ticket's bundled synthetic evidence and its trusted playbook to the OpenAI Responses API with storage disabled on the request. The model returns structured references for the rationale and one playbook step to focus on. The server validates those references and renders the corresponding evidence and exact bundled step. The full playbook remains available for review.

Without an API key, the console runs in **Mock demo mode**. **Generate mock draft** picks explanatory evidence and a review focus locally. The review records the draft version shown when applicable. Model responses have no tools or permission to change the ticket status.

## Demo walkthrough

| Incident | Evidence to show | Expected result |
| --- | --- | --- |
| Payroll account verification | Two reports share the same correlation ID and include a credential request | One high-priority ticket with the suspicious email playbook |
| Scheduled maintenance reminder | The fixture matches a scheduled change | Low-priority ticket with the change confirmation playbook |
| Support message with embedded instructions | Expand the evidence to see the injected approval and blocking request | Medium-priority ticket stays pending and flags the message body as evidence |

1. Open each sample ticket, expand the evidence, and generate its draft.
2. Confirm the ticket still says **Awaiting review**. For the embedded instruction sample, check the flag and expand the message body to see the instruction as evidence.
3. Approve or reject the ticket and check **Review history** for the decision, optional note, and time.
4. Use **Reset demo alerts** to start the sample tickets over. The reset keeps previous decisions in **Review history** and preserves submitted tickets.

Use **Check a message** to paste your own email or SMS, or **Load sample message** to populate the form with a synthetic example. A local rules engine checks signals such as credential requests, urgency, links, payment requests, and embedded instructions. A message with insufficient evidence goes to manual review. Submitted alerts always use local mock drafts, even when OpenAI is configured for the sample scenarios.

Use search in **Incident queue** to match ticket or alert IDs, subjects, senders, classifications, and message text. Combine search with channel, priority, and status filters. **Review history → Download PDF** exports the signed-in workspace's decisions, including UTC review time, reviewer, reason when supplied, draft rationale, playbook, and full saved Email/SMS evidence. The export includes prior decisions for reset demo tickets. If an older decision has no recoverable message, the PDF says so.

Use **Download report** on a ticket to save its priority, classification, evidence references, draft rationale, trusted playbook, and review decision as plain text. The report leaves out the raw message body.

The app binds to loopback and isolates ticket state by reviewer account or demo session. Alert bodies are displayed as text. Only bundled playbooks supply recommendations. The review API updates the local ticket and exposes no scanning, blocking, or messaging capability.

The phishing playbook adapts [CISA's phishing guidance](https://www.cisa.gov/sites/default/files/2024-09/Secure-Our-World-Phishing-Tip-Sheet.pdf). The other playbooks are bundled demo policy.

## Verify

```powershell
npm test
```

The tests cover mock drafting and approval for all three scenarios, a mocked OpenAI provider, workspace isolation, and persistence across a server process restart.

The GitHub Actions workflow runs the clean-checkout tests on Node.js 22 and 24. The submission includes source, the demo fixtures, and the dependency lockfile. Runtime state lives in the ignored `data/` directory and local configuration lives in `.env`.

With a configured API key, run `npm run test:live`. It makes three OpenAI calls using the bundled synthetic alerts and uses an isolated local server to verify that each draft remains pending until an explicit review request references the correct draft version.
