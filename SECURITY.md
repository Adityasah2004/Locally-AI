# Security

## Report a problem

Please don't put security problems in a public issue. Use [Report a vulnerability](https://github.com/Adityasah2004/Locally-AI/security/advisories/new). Say which version you use, what you did, and what happened.

This is a small project without a fixed response time. Only the newest release gets fixes.

## What the app protects

- The model server and the helper listen only on this computer, and other websites can't use them.
- Pages a model opens are checked at every redirect and can't lead to this computer or the home network.
- Code written by a model runs in a sealed frame without network access.
- Links written by a model need your approval once a chat has read private data.
- Mail is sent only after you approve it.
- Downloaded parts are checked against fixed SHA-256 sums.

## What it doesn't protect

- Logins for mail and calendars are kept in `connectors.json`, which only your user account can read. The file isn't encrypted.
- Custom MCP commands you add run without a sandbox.
- A web page or mail can contain text that tries to mislead a model. The approvals limit the damage but can't rule it out.
