#!/usr/bin/env bash
set -euo pipefail

# Vast's SSH launch shell can arrive with an empty PATH even though the
# pinned image has its Python environment installed. Resolve the downloader
# from the image explicitly instead of treating that shell quirk as a missing
# dependency.
export PATH="/venv/main/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"

# Idempotent bootstrap for the benchmarked ComfyUI image. It deliberately
# fails when a revision/checksum is missing instead of silently downloading a
# moving model or custom-node version.
: "${VASTAI_MODEL_VARIANT:=FP8}"
: "${VASTAI_DIFFUSION_REPO:=black-forest-labs/FLUX.2-klein-4b-fp8}"
: "${VASTAI_DIFFUSION_REVISION:=5b4408e59397a4a37ccb46afe426d8ed86379441}"
: "${VASTAI_DIFFUSION_PATH:=flux-2-klein-4b-fp8.safetensors}"
: "${VASTAI_TEXT_ENCODER_REPO:=Comfy-Org/z_image_turbo}"
: "${VASTAI_TEXT_ENCODER_REVISION:=429cce00bd1829a3dfd6c57c3204772542876215}"
: "${VASTAI_TEXT_ENCODER_PATH:=split_files/text_encoders/qwen_3_4b.safetensors}"
: "${VASTAI_VAE_REPO:=Comfy-Org/flux2-dev}"
: "${VASTAI_VAE_REVISION:=ca4ac7c84eb42f3200fffc85b5fbee67129e6ffa}"
: "${VASTAI_VAE_PATH:=split_files/vae/flux2-vae.safetensors}"
: "${VASTAI_CHECKSUM_FILE:=/workspace/openslop/model-checksums.sha256}"
: "${VASTAI_WORKFLOW_SOURCE:=/workspace/openslop/workflows}"

# Keep downloaded models, workflows, and the running process under the same
# ComfyUI checkout. In the pinned image /workspace/ComfyUI is a different
# directory from the application at /opt/workspace-internal/ComfyUI.
if [[ -f /opt/workspace-internal/ComfyUI/main.py ]]; then
  : "${VASTAI_COMFYUI_ROOT:=/opt/workspace-internal/ComfyUI}"
elif [[ -f /workspace/ComfyUI/main.py ]]; then
  : "${VASTAI_COMFYUI_ROOT:=/workspace/ComfyUI}"
else
  echo "Pinned ComfyUI checkout was not found" >&2
  exit 4
fi
: "${VASTAI_MODEL_CACHE:=$VASTAI_COMFYUI_ROOT/models}"
: "${VASTAI_WORKFLOW_TARGET:=$VASTAI_COMFYUI_ROOT/user/default/workflows/openslop}"

HF_CLI="$(command -v huggingface-cli || command -v hf || true)"
[[ -n "$HF_CLI" ]] || { echo "huggingface-cli or hf is required" >&2; exit 2; }
command -v sha256sum >/dev/null || { echo "sha256sum is required" >&2; exit 2; }
[[ "$VASTAI_MODEL_VARIANT" == "FP8" ]] || { echo "Only the pinned FP8 worker profile is enabled" >&2; exit 2; }

mkdir -p "$VASTAI_MODEL_CACHE" "$VASTAI_WORKFLOW_TARGET"
download_model_file() {
	local repository="$1"
	local revision="$2"
	local source_path="$3"
	local target_path="$4"
	local staging="$VASTAI_MODEL_CACHE/.openslop-download"
	mkdir -p "$staging"
	if [[ "$(basename "$HF_CLI")" == "hf" ]]; then
		"$HF_CLI" download "$repository" "$source_path" \
			--revision "$revision" \
			--local-dir "$staging"
	else
		"$HF_CLI" download "$repository" "$source_path" \
			--revision "$revision" \
			--local-dir "$staging" \
			--local-dir-use-symlinks False
	fi
	local downloaded="$staging/$source_path"
	test -s "$downloaded"
	mkdir -p "$VASTAI_MODEL_CACHE/$(dirname "$target_path")"
	mv -f "$downloaded" "$VASTAI_MODEL_CACHE/$target_path"
	rm -rf "$staging"
}

# Download one file at a time into the ComfyUI model directories. This avoids
# retaining a full repository checkout or a second copy of a large weight.
download_model_file "$VASTAI_DIFFUSION_REPO" "$VASTAI_DIFFUSION_REVISION" "$VASTAI_DIFFUSION_PATH" "diffusion_models/flux-2-klein-4b-fp8.safetensors"
download_model_file "$VASTAI_TEXT_ENCODER_REPO" "$VASTAI_TEXT_ENCODER_REVISION" "$VASTAI_TEXT_ENCODER_PATH" "text_encoders/qwen_3_4b.safetensors"
download_model_file "$VASTAI_VAE_REPO" "$VASTAI_VAE_REVISION" "$VASTAI_VAE_PATH" "vae/flux2-vae.safetensors"

if [[ ! -s "$VASTAI_CHECKSUM_FILE" ]]; then
  echo "Missing model checksum manifest: $VASTAI_CHECKSUM_FILE" >&2
  exit 3
fi
(cd "$VASTAI_MODEL_CACHE" && sha256sum -c "$VASTAI_CHECKSUM_FILE")

test -s "$VASTAI_WORKFLOW_SOURCE/flux2_t2i_api.json"
test -s "$VASTAI_WORKFLOW_SOURCE/flux2_i2i_api.json"
cp "$VASTAI_WORKFLOW_SOURCE"/*.json "$VASTAI_WORKFLOW_TARGET"/

# SSH launch mode keeps the container alive but does not always start the
# ComfyUI server. Start the pinned image's native ComfyUI entrypoint only when
# the API port is not already listening.
if ! (command -v ss >/dev/null && ss -ltn | awk '{print $4}' | grep -Eq '(^|:)18188$'); then
  cd "$VASTAI_COMFYUI_ROOT"
	nohup /venv/main/bin/python main.py --listen 0.0.0.0 --port 18188 > /workspace/openslop/comfyui.log 2>&1 < /dev/null &
fi
echo "OpenSlop ComfyUI bootstrap verified: root=$VASTAI_COMFYUI_ROOT pinned FP8 bundle, no GGUF custom node, image/model sources checksum-verified"
