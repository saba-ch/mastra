---
'@mastra/auth-better-auth': patch
---

Fixed sign-out with Better Auth on a production server without a `baseURL`. Better Auth then names its session cookie `__Secure-better-auth.session_token`, and `POST /auth/logout` now clears that cookie, so signing out of Studio or an app ends the session in the browser.
