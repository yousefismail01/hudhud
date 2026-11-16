# Email templates

Paste into Supabase → Authentication → Emails (Templates).

| File | Template | Subject |
|---|---|---|
| `confirm.html` | Confirm signup | Confirm your email for Hudhud |
| `reset.html` | Reset password | Reset your Hudhud password |

`{{ .ConfirmationURL }}` is filled in by Supabase. The hosted project does not read these files; they are kept here so the wording is in the repo.
