# Vast.ai trên OpenSlop-Cloud

Tài liệu này mô tả cấu hình production V2.1. Vast.ai chỉ cung cấp ảnh; TTS, phụ đề, timeline, animation và FFmpeg tiếp tục dùng pipeline/provider hiện có.

## Cấu hình chính thức

- GPU mặc định: 1 × RTX 3060 12GB, on-demand, tối đa `$0.09/h`.
- RAM hệ thống tối thiểu: 32GB; Ephemeral container disk đề xuất: 45GB (ngưỡng hard floor 32GB, chưa được live-validate về unpacked peak).
- Model: FLUX.2 Klein 4B, 1024×576, 4 steps, batch 1, concurrency 1, VAE tiling.
- Variant mặc định: Distilled FP8. Worker chỉ tải `diffusion_models/flux-2-klein-4b-fp8.safetensors`, `text_encoders/qwen_3_4b.safetensors` và `vae/flux2-vae.safetensors`; không tải Base, Q4, Q5 hoặc model dự phòng.
- Chế độ mặc định: `ephemeral` — tạo, chạy batch, tải và kiểm checksum, sau đó destroy.
- `stop`: giữ dữ liệu và dừng GPU; storage vẫn có thể phát sinh phí.
- `persistent`: giữ instance chạy; chỉ dùng khi đã cân đối chi phí.

RTX 3090 chỉ là fallback trong policy, không tự động nâng cấp.

## Cấu hình server

Đặt các biến trong `.env.local` ở server, không đưa vào browser:

```env
VASTAI_COMFYUI_BASE_URL=http://<instance>/comfyui
VASTAI_COMFYUI_WRAPPER_URL=http://<instance>:8188
VASTAI_COMFYUI_WORKFLOW_JSON=C:\path\to\flux2_i2i_api.json
VASTAI_COMFYUI_IMAGE_DIGEST=sha256:5b99dcfcf266b93772ac0f40d2188e185975acfd3e69209f005794fb20e7b10e
VASTAI_MODEL_CHECKSUMS_JSON={"diffusion_models/flux-2-klein-4b-fp8.safetensors":"97ed34fe0567e436200f2faee3939b88f2b5d99f8af2a4dc16532c4245c0ccb6","text_encoders/qwen_3_4b.safetensors":"6c671498573ac2f7a5501502ccce8d2b08ea6ca2f661c458e708f36b36edfc5a","vae/flux2-vae.safetensors":"d64f3a68e1cc4f9f4e29b6e0da38a0204fe9a49f2d4053f0ec1fa1ca02f9c4b5"}
VASTAI_MODEL_LICENSE_ACK=Apache-2.0
```

V2.1 cố ý không cho thuê instance mới nếu thiếu image digest, model checksums, custom-node revision, license acknowledgement hoặc workflow JSON. Đây là guard chống tải nhầm phiên bản, không phải lỗi API.

Bootstrap idempotent nằm ở [bootstrap-comfyui.sh](../scripts/vastai/bootstrap-comfyui.sh). Với Ephemeral, model được giữ trong suốt phiên batch nhưng mọi project, reference, output, workflow và report dài hạn phải được tải về local trước cleanup. `stop` vẫn có thể phát sinh phí storage.

## Audit storage offline

- Docker image pin có 37 layer, khoảng **7.91 GiB compressed**; kích thước unpacked chưa có trong archive benchmark.
- Bundle Distilled FP8 đã pin theo ba nguồn file riêng: khoảng **12.4518 GB decimal / 11.5967 GiB**. Bootstrap tải từng file trực tiếp, không checkout cả repository.
- Archive benchmark local hiện có khoảng **316.79 MiB**; archive này không chứa image layers, ComfyUI install, model weights, dependency tree hoặc `df/du` trace từ worker.
- Ước tính bảo thủ: 7.91 GiB image + 11.5967 GiB model + 8 GiB runtime + 2 GiB temp + 1 GiB output working set + 10 GiB headroom = **40.5067 GiB**, làm tròn minimum offline **41 GiB** và cấu hình đề xuất **45 GiB**.
- 32 GiB chỉ là hard floor để preflight; chưa được tuyên bố là đủ cho image unpacked. Worker phải kiểm tra free disk trước inference.
- Không tạo Persistent Volume mặc định. Không giữ output/reference trên Vast sau khi checksum local đã hợp lệ.

Đây là audit offline, không phải số đo live mới. Cần một phiên GPU được xác nhận riêng nếu muốn đo exact unpacked peak disk.

Bản audit đầy đủ nằm ở [vastai-storage-audit.md](./vastai-storage-audit.md).

## Quy trình tạo video

1. Tạo Story Script, Character Bible và Environment Bible.
2. Tạo Scene Plan và chọn tối đa 3 reference ID/scene.
3. Gọi `/api/vastai/production` để tạo plan/checkpoint idempotent.
4. Sau khi review offer, bandwidth và tổng chi phí cold-start, mới dùng route confirmation-gated để thuê.
5. Provider Vast.ai gửi workflow thật tới ComfyUI, tải ảnh về AssetBundle và lưu theo Project/Scene.
6. QC tách technical success khỏi visual quality pass; ảnh lỗi được retry/review.
7. Khi checksum đã hợp lệ và không còn job pending, Ephemeral mới được destroy.
8. Pipeline cũ tiếp tục tạo TTS, subtitle, animation và render FFmpeg.

Checkpoint `vastai-checkpoint.v2.1` giữ trạng thái job và không submit lại job đã `succeeded` sau restart.

## Lỗi thường gặp

- `Pinned deployment is not ready`: bổ sung digest/checksum/revision/ack/license/workflow; không thuê lại ngay.
- `instance is not owned`: lifecycle chỉ được stop/destroy instance có label bắt đầu bằng `openslop-` và thuộc account hiện tại.
- OOM: giữ concurrency 1 và VAE tiling; profile production mặc định giữ FP8 đã pin. Q4_K_M/Q5_K_M chỉ được bật khi có manifest file/checksum riêng, không tự tải thêm vào worker FP8.
- 3 references: planner có hỗ trợ nhưng chưa được benchmark live trong phiên đã xác nhận; giao diện phải hiển thị trạng thái chưa benchmark.
- Lưu ý nghiệm thu: artifacts của instance cũ trỏ tới Base FP8; không dùng các số throughput đó để tuyên bố Distilled đã benchmark. Phiên mới phải chạy đúng checkpoint Distilled.
- Instance `exited`, `unknown`, `offline`: watchdog không retry vô hạn; dừng/destroy theo policy và review offer mới.

## Rollback

- Không dùng `supabase db reset`.
- Tắt/chuyển provider ảnh về provider đã pin trong project cũ; các project/provider cũ không bị xóa.
- Migration `011` là additive. Backup DB trước migration nằm trong `tmp/supabase/pre-v21-migration.sql`.
- Nếu cần rollback ứng dụng, deploy revision trước đó nhưng giữ migration additive; chỉ tạo migration down riêng sau khi có backup và xác nhận schema dependency.
