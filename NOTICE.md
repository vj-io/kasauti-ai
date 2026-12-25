# Notice

The files in `golden/` are derived from two public repositories, both under the MIT License.

| Golden file | Derived from | Copyright line in that repo's LICENSE |
|---|---|---|
| `board_*.json` (entry fields only) | `dl1683/irys-stateful-swarms`, `examples/*/swarm/blackboard_iter_12_final.json`, commit `df49048` | Copyright (c) 2026 Devansh |
| `sources_*.json` (extracted text segments) | `harveyai/harvey-labs`, `tasks/*/documents/*`, commit `5f5ff55` | Copyright (c) 2026 Harvey AI |
| `assay_*.json`, `tokens.json` | Output of `kasauti_ref/` on the two sets above | — |

The MIT License permits copying and redistribution provided the copyright notice and the
permission notice are included. If you publish the golden files in your own repository, add both
upstream LICENSE files under `third_party/` and keep this notice.

As far as I can tell, the task documents in Harvey LAB describe fictional companies and people
created for the benchmark. Check before relying on that.

Nothing here is legal advice.
