# Extension-first digit ledger

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/linjiangyu52-coder/makefun-phone-ledger-p785/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/linjiangyu52-coder/makefun-phone-ledger-p785/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)

A Node 22 entry for make.fun's Fastest Phone Normalizer: messy
international phone numbers in, E.164 (or INVALID) out, one line each.

`main.ts` is a one-line import so Node's type stripping costs almost
nothing; the ledger lives in `core.mjs`. Each line is scanned once:
the first letter or `#` opens a tail that must be a well-formed
extension, digits are kept in a small ledger in order, the prefix
(`+`, `00`, `011`, bare trunk 0, ten North American digits, or a bare
calling code) is read in the rules' order, and the calling code is a
single direct-indexed lookup into a 1000-slot table packing the 46
codes' lengths, trunk flags and allowed national lengths. Answers are
written as bytes into one preallocated buffer.

Verified exact against all four public examples, including the
52,000-line practice test.
