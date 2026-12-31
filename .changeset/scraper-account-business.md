---
'@accounter/scraper-app': minor
---

One vault can now upload to several Accounter businesses. Add each business with its own API key in
the new Businesses tab, and choose in the Accounts tab which one every account goes to, or ignore
it. A run uploads each account to its own business, with one login and one OTP per source, and pauses
for an account you haven't decided about. A vault with a single API key opens as before: the key
becomes its first business, and the accepted accounts go to it. Once a vault is saved with this
version, an older version of the app no longer finds an API key in it.
