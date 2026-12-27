# Quality rubric and promotion gate

Score each completed run from 0 to 5 in these dimensions:

| Dimension | 0 | 3 | 5 |
|---|---|---|---|
| Correctness | Does not meet task | Meets core behavior with caveats | Meets acceptance criteria with evidence |
| Stability | Regresses or flakes | Works in focused checks | Passes focused and regression checks |
| Quality | Output unusable | Reviewable with defects | User-acceptable and consistent |
| Efficiency | Excessive cost/time | Within expected range | Measured improvement or best safe option |
| Reusability | One-off workaround | Some reusable notes | Clear rule, reproduction, and guard |

Record a score only when the evidence supports it. Do not convert an API
success into a visual-quality pass, and do not convert a generated artifact
into proof of provider or model compatibility beyond what was tested.

## Promotion rules

A candidate can become `verified` only when:

1. the result is reproducible or the limitation is explicitly documented;
2. evidence paths and actual measurements are recorded;
3. a focused regression check exists or the reason it cannot exist is stated;
4. no higher-risk approval boundary was bypassed.

If any condition is missing, use `observed` or `hypothesis`. If a rule was
tested and disproved, mark it `retired` with the counter-evidence.
