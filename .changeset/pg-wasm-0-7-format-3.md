---
"@e4a/pg-js": minor
---

Read container format 3, by moving `@e4a/pg-wasm` from `^0.6.5` to `^0.7.1`.

pg-js opens containers through `StreamUnsealer`. 0.7.0 reads format 3 in memory mode only; streaming-mode reading ships in 0.7.1, so the range starts there. The 0.7 API is the 0.6 one (`public_identity()` and `skipEncryption` are still present), so nothing else in pg-js changes.

A caret range on a 0.x version never resolves the next minor, so no earlier `@e4a/pg-js` release can read format 3 on its own. Sealing still writes format 2.

privacybydesign/postguard-js#301
