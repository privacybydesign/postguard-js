---
"postguard-website": patch
---

Show who a download claims to be from before the recipient scans.

The `Ready` screen on `/download` has had a line for this since privacybydesign/postguard-js#232: "These files claim to be from", with the caveat that it can only be confirmed after decryption. It did not render, because `@e4a/pg-js` reported the claimed sender without an email. That is fixed in the same release, so the line shows now.

The claimed sender also gets its own variable on `/download`, apart from the one that holds what `decrypt()` verified. It can no longer reach the `Confirm` or `Done` panel, which draw a tick.
