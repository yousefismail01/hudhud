# Email templates

The app confirms a new email account and resets a password with a **code typed
into the app**. The emails carry the code and no link at all: nothing to tap,
no button, no image, no address on another domain. (The first templates held a
button to a `…supabase.co` link with an app-scheme redirect inside it; the
recipient's server refused the message for its content.)

The hosted project does not read these files. Paste each one by hand in
Supabase → Authentication → Emails → Templates, replacing the whole body
(Source view), and set the subject:

| File | Template to replace | Subject |
|---|---|---|
| `confirm.html` | **Confirm signup** | Your Hudhud sign-up code |
| `reset.html` | **Reset password** | Your Hudhud password code |

`{{ .Token }}` is the one-time code; Supabase fills it in. Leave every other
template as it is: the app sends no other email.

## Settings to check

Authentication → Sign In / Providers → Email:

- **Confirm email**: on. (Off, sign-up signs in at once and no code is sent.)
- **Email OTP length**: 6 is what the emails and the app expect by default. The
  app accepts 6 to 10 digits, so a longer setting still works.
- **Email OTP expiration**: 3600 seconds (an hour) is the default and is fine.
  A wrong code and an expired one get the same answer from Supabase, and the
  app says "That code is wrong or has expired."

Supabase sends one email to an address a minute at most; the app's "Send again"
waits that minute. With custom SMTP (Resend) there is also an hourly limit on
emails for the whole project, under Authentication → Rate Limits: look at what
it is set to, since it starts low, and raise it before a launch.

In Resend, keep click and open tracking **off** for the sending domain: tracking
rewrites the message, and these emails are meant to hold nothing but text.

## Links still work

The app still accepts a link that returns to `auth/callback` (emails sent before
this change, and Apple and Google sign-in, which use the same return). Nothing
new depends on it.
