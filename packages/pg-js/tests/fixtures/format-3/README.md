Container format 3 vectors, copied from `pg-core/testdata/format-3` in
privacybydesign/postguard at `91c7f80` (2026-12-08). `tests/format-3-read.test.ts`
opens them through the real `@e4a/pg-wasm`.

| file                   | what it is                                                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stream-privsig.bin`   | a streaming container sealed for `alice` and `bob`, signed by `sender@sample.test` with a public policy (the email) and a private one (name and mobile number) |
| `stream-privsig.plain` | its plaintext                                                                                                                                                  |
| `vk.json`              | the PKG's verifying key, as `/v2/sign/parameters` returns it                                                                                                   |
| `usk-alice.json`       | Alice's user secret key, as `/v2/irma/key/{timestamp}` returns it                                                                                              |

Do not regenerate these. They are what a reader has to keep opening whatever a
sealer does next. The README next to the originals has the rest of the set.
