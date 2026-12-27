# Vast.ai storage audit — Temporary GPU Worker

Audit date: offline source/artifact review. No GPU was rented during this audit.

## Evidence

| Component                           | Evidence                                                                      |                                                                    Result |
| ----------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------: |
| ComfyUI Docker image                | Registry manifest for `vastai/comfy:v0.50.0-cuda-13.2-py312`, 37 amd64 layers |                                                       7.91 GiB compressed |
| Docker image digest                 | Read-only registry lookup                                                     | `sha256:5b99dcfcf266b93772ac0f40d2188e185975acfd3e69209f005794fb20e7b10e` |
| Selected Distilled FP8 model bundle | Three pinned Hugging Face files and LFS checksums                             |                                          12.4518 GB decimal / 11.5967 GiB |
| Local benchmark artifacts           | `tmp/vastai/instance-67756823`                                                |                                                                316.79 MiB |
| Worker disk trace                   | `df`/`du`/overlay snapshot in authorized archive                              |                                                              Not captured |
| Unpacked image size                 | Docker layer metadata from worker                                             |                                                              Not captured |

The selected bundle is deliberately limited to these three files:

- `diffusion_models/flux-2-klein-4b-fp8.safetensors` — 4,070,624,520 bytes
- `text_encoders/qwen_3_4b.safetensors` — 8,044,982,048 bytes
- `vae/flux2-vae.safetensors` — 336,213,556 bytes

Q4, Q5 and alternate checkpoints are not downloaded. Each file is checksum-verified after download.

## Capacity decision

Offline conservative working set:

```text
7.91 GiB  container image (compressed evidence)
11.5967 GiB selected Distilled FP8 model bundle
8.00 GiB  ComfyUI/runtime allowance
2.00 GiB  temporary files
1.00 GiB  output working set
10.00 GiB safety headroom
--------
40.5067 GiB estimated working disk
```

Decision:

- `41 GiB`: rounded offline minimum estimate.
- `45 GiB`: recommended Ephemeral container disk and new default.
- `32 GiB`: preflight hard floor only; not declared live-safe until a worker records unpacked peak disk.
- No Persistent Volume is created by the rental route.

The worker must fail before inference when free disk is below the estimated minimum. Images, references, workflow JSON and reports are downloaded to local storage; remote files become eligible for cleanup only after local existence and SHA-256 match are verified.

## Billing verification — instance 67756823

The official CLI invoice payload reports `$1.568` for the one-day instance charge. The user-visible amount was `$1.56`; this audit does not invent a separate adjustment for the `$0.008` difference. The itemized charges are:

| Item                           |     Amount |
| ------------------------------ | ---------: |
| GPU — 0.953 h × $0.064/h       |     $0.061 |
| Disk — 7.993 h × $0.046/h      |     $0.370 |
| Download — 20.7 GB × $0.053/GB |     $1.104 |
| Upload — 0.6 GB × $0.053/GB    |     $0.033 |
| **Total from CLI**             | **$1.568** |

The dominant cost was download bandwidth, not GPU time. Destroying the instance ended future storage billing but cannot reverse already-recorded transfer charges.

As a share of the CLI total, download bandwidth is approximately **70.4%** and GPU time is approximately **3.9%**. The invoice does not contain a packet-level breakdown by Docker/model/dependency, so the causal attribution below is evidence-based rather than an exact network trace:

- Docker image registry manifest: 8.49 GB decimal compressed.
- Selected Distilled FP8 model bundle: 12.4518 GB decimal.
- Combined image + Distilled model cold-start upper bound: 20.9451 GB decimal, close to the invoiced 20.7 GB download line.
- Local benchmark artifacts: only 0.317 GB decimal, so generated output files cannot explain most of the 20.7 GB download line.
- The remaining transfer is consistent with dependency/bootstrap/cache traffic, but was not separately logged in the archived worker.

## Recommended configuration before the next rental

```text
mode: ephemeral
gpu: 1 × RTX 3060 12GB, on-demand
disk: 45 GB container disk
model: FLUX.2 Klein 4B Distilled, FP8 selected bundle only
resolution: 1024 × 576
steps: 4
batch: 1
concurrency: 1
VAE tiling: enabled
idle timeout: 5 minutes
remote retention: none after verified local download
```

The next rental remains confirmation-gated. The ranking now requires explicit storage, download and upload bandwidth pricing. An offer with `verified: null` is rejected even when the search query requested verified hosts.

The prior instance's model files were Base FP8, despite earlier labels calling the run Distilled. That run is retained for billing evidence only; its throughput and quality measurements are not valid acceptance evidence for the Distilled checkpoint.
