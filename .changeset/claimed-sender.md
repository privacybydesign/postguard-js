---
"@e4a/pg-js": major
---

Rename `InspectResult.sender` to `claimedSender`, and move to `@e4a/pg-wasm` 0.9.

`Opened.inspect()` reads the sender off the header before anything is decrypted. That identity is only claimed: its header signature verifies, but nothing binds it to the ciphertext yet (privacybydesign/postguard#338). The field is now named for what it is. This is the pg-js half of the rename decided in privacybydesign/postguard#340. `decrypt()` keeps `sender`, for the identity the unsealer verified.

**Breaking**

- `InspectResult.sender` is now `InspectResult.claimedSender`. Read `(await opened.inspect()).claimedSender`, and do not show it as a verified sender.
- `decrypt()`'s `sender` is only ever what the unsealer verified. It used to fall back to the header's claimed sender when the unsealer returned none, which handed an unverified identity to callers under the verified name. It is `null` in that case now.

**Fixed**

- `inspect()` reported the claimed sender with `email: null` and no `attributes` for every container (checked on 2.3.4 and 1.11.0). The unsealer returns the header's public policy on its own, and it was parsed as if it were the `{ public, private }` pair that `unseal` returns. `claimedSender.email` and `claimedSender.attributes` are filled in now, and `claimedSender.raw` is `{ public: <policy> }`, the same shape as the `raw` of `decrypt()`'s `sender`.

**`@e4a/pg-wasm` `^0.9.0`**

- pg-js calls `claimed_sender()`, which replaced `public_identity()` in 0.8. A missing accessor is no longer swallowed into "no sender".
- A container whose header-signature block was swapped is refused with `the sender claimed in the header does not match the sender sealed in the ciphertext`, where 0.7 said `incorrect signature`. `decrypt()` still raises `IdentityMismatchError`, with that error as its `cause`.
- 0.9 is the first release built on `rand` 0.10. Nothing changes on the wire: sealing still writes format 2, and formats 2 and 3 are both read.

privacybydesign/postguard-js#301
