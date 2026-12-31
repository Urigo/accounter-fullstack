---
'@accounter/client': patch
---

The sign-in screen says who can sign in, and where everyone else should go. It used to ask for "your
Auth0 account", the name of the sign-in provider, and said nothing about invitations. It now asks
for the email address of your workspace or of your invitation, and a visitor without a workspace
gets a link to the part of the landing page that says how to get one. That link, and any other link
to a section of the landing page, now opens at that section instead of the top of the page. The logo
beside the form is visible in the light theme.
