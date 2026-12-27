# Vast.ai / ComfyUI HTTP 400 audit

## Scope

This audit is offline only. No Vast.ai instance was rented for this change.

The last live calibration report recorded `ComfyUI /prompt returned 400`, but the
attempt predates request/response capture. The report therefore does **not**
contain the HTTP response body, `error`, `node_errors`, `details`, or the
ComfyUI version returned by the worker. The exact server-side rejection cannot
be proven retroactively.

## Evidence from the submitted payload

The pinned raw API files were inspected before the fix:

- T2I SHA-256: `e4a205d739fb470333cd6a1134a60f49a12d5fe16d0df77d33a092f3a6111fc3`
- I2I SHA-256: `17fff39c880daec3dd5d3971a9cc9aff77c0fa7b9f3af6f5b65eba944fd0ad3b`
- T2I `SaveImage` pointed to node `75:65`, whose active guider used CFG 5.
- The same file contained a second Distilled-style branch at `77:*` with CFG 1,
  but that branch was not connected to `SaveImage`.
- I2I `SaveImage` also pointed to the `75:*` branch even though a separate
  `92:*` multi-reference graph existed in the same payload.
- The I2I file contained three `LoadImage` nodes, but the output graph for the
  submitted request did not select the requested 1/2/3-reference branch.

These are confirmed workflow defects. They explain why the payload could not
reliably represent the requested Distilled/reference mode, but they are not
claimed as the sole cause of the old HTTP 400 because the response body was not
saved.

## Offline fix

`lib/vastai/workflow-validator.ts` now:

1. Selects the Distilled T2I graph (`77:*`, CFG 1) and removes unreachable UI
   export nodes.
2. Selects the correct I2I graph for exactly 1, 2, or 3 references.
3. Connects I2I `SaveImage` to the selected `92:105` decode output.
4. Normalizes output dimensions to 1024×576 and batch size 1.
5. Checks API-format links, required inputs, node classes, model filenames,
   steps, dimensions, reference count, and SaveImage connectivity.
6. Rejects Base, GGUF, Q4, and Q5 filenames.
7. Can compare the workflow against the worker's `/object_info` schema.

`worker-manager.ts` now runs `/system_stats` followed by `/object_info` and
the three normalized I2I variants before a worker lease is returned. A failed
preflight blocks inference and does not retry the same payload.

The calibration route now orders live work as four progressive smoke stages
(T2I, 1 reference, 2 references, 3 references). It starts the remaining 36
images only after all four smoke jobs succeed.

The request/response capture was also added for future rejections: the thrown
ComfyUI error retains both the exact API workflow request and the server
response, including `node_errors` when present. The calibration manifest now
persists those details.

## Validation result

The pinned T2I and all three normalized I2I variants pass the offline validator.
The targeted Vast.ai suite passes, including the new workflow tests. Production
mode remains locked because no live image has succeeded yet.

## Official API compatibility references

- ComfyUI's API specification defines `POST /prompt` as accepting an API-format
  workflow under the `prompt` field and returning a structured 400 prompt error:
  [ComfyUI OpenAPI](https://github.com/Comfy-Org/ComfyUI/blob/master/openapi.yaml)
- The pinned Flux 2 node implementations define `EmptyFlux2LatentImage` and
  `Flux2Scheduler` with width, height and steps inputs:
  [ComfyUI Flux nodes](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_flux.py)
- ComfyUI's official workflow templates use the same Flux 2 node family, but
  UI workflow JSON must not be sent directly to `/prompt`; the provider uses
  the normalized API graph:
  [ComfyUI workflow templates](https://github.com/Comfy-Org/workflow_templates)
