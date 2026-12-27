#!/usr/bin/env node
/*
 * Crop the Codex ImageGen contact sheets and attach one crop to every image
 * element in the current project. This is intentionally image-only: existing
 * speech/audio generation is preserved byte-for-byte in the project row.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const sharp = require("sharp");
const { createClient } = require("@supabase/supabase-js");

const projectId = process.env.OPENSLOP_PROJECT_ID || "dc0759bd-2e5e-4dcf-92cc-86aa28206136";
const manifestPath = path.resolve(
  process.env.CONTACT_SHEET_MANIFEST || "tmp/watchtower-336/manifest.json",
);
const outputRoot = path.resolve(
  process.env.CONTACT_SHEET_OUTPUT || "tmp/watchtower-336/codex-panels",
);
const sheetRoot = path.resolve(
  process.env.CONTACT_SHEET_ROOT || "C:/Users/Son/.codex/generated_images/01a2a232-358a-7440-93d3-ef8fa9127d46",
);

const sheetNames = [
  "exec-6cab5f48-b20f-4b3f-beeb-420fd8a05711.png",
  "exec-9dc2f53c-2d63-40e6-bd5f-c83ecad355c4.png",
  "exec-a52c6aa1-3229-4377-8158-b9136b9f8181.png",
  "exec-4574b54a-966e-4037-b918-2e09db575031.png",
  "exec-6c2d40d6-871b-47ee-826c-602a76d28b29.png",
  "exec-fa00d087-80f3-4420-808c-57a82c348bc3.png",
  "exec-ee6cf59c-ec1b-4eb8-a85b-6a17657d39dd.png",
  "exec-87497686-6992-4865-b4d1-21b11a7056f2.png",
  "exec-5997e8dd-d1f1-4481-8b2b-98062ec16a8b.png",
  "exec-05cf4c05-af46-45a2-816b-fbbdaf09655e.png",
  "exec-c9e1a2c4-a89f-417a-a87e-465ff7ed5b97.png",
  "exec-7f6ea5c6-c8c4-4c42-a112-e9c220502978.png",
  "exec-d75c857a-fc88-486f-b0fb-e00fb3dbbd28.png",
  "exec-524ab429-46ce-4b30-8020-a62d45ac5c19.png",
  "exec-c2b42f4a-d899-49fc-b7ba-4c86ff4bdb6c.png",
  "exec-a45de257-03d3-407a-a06d-3027f71a2aa0.png",
  "exec-daaa864d-57f7-45f7-84cc-0806183c027b.png",
  "exec-55967a2e-8d6d-4eba-8793-11cf029f1fc8.png",
  "exec-74619d06-0129-404c-8785-f9c82b6618a4.png",
  "exec-eb4168cf-ac07-4e3b-8c5b-de156ee5ad95.png",
  "exec-facb9809-c097-4ba9-a558-500229108313.png",
  "exec-fbcc4ac2-5e7d-4ac2-b588-1d2f8081d616.png",
  "exec-4e4e8336-089d-474a-b5a8-c2c3ee36de6f.png",
  "exec-ee2e451c-5a8f-46c4-ab10-3942887c2927.png",
  "exec-19ac838c-d52d-48af-a3ce-74098b64e26a.png",
  "exec-d88367c5-b9bb-489b-8ac2-61110d5e4dda.png",
  "exec-0351471b-9cad-475f-8352-3e1e43c8ce24.png",
  "exec-8e4fc692-0630-48d5-89da-3ee6440d7ca5.png",
];

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const publicUrl = (base, objectPath) =>
  `${base.replace(/\/$/, "")}/storage/v1/object/public/blob/${objectPath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;

function imageIds(script) {
  return [...script.matchAll(/<image\b[^>]*\bid="([^"]+)"/g)].map((match) => match[1]);
}

async function cropSheet(source, destinationDir) {
  const image = sharp(source);
  const { width, height } = await image.metadata();
  if (!width || !height) throw new Error(`Could not read dimensions: ${source}`);
  const margin = Math.max(2, Math.round(Math.min(width / 3, height / 4) * 0.008));
  const panels = [];
  for (let row = 0; row < 4; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      const left = Math.round((column * width) / 3) + margin;
      const top = Math.round((row * height) / 4) + margin;
      const right = Math.round(((column + 1) * width) / 3) - margin;
      const bottom = Math.round(((row + 1) * height) / 4) - margin;
      const index = row * 3 + column;
      const panelPath = path.join(destinationDir, `panel-${String(index + 1).padStart(3, "0")}.png`);
      await sharp(source)
        .extract({ left, top, width: right - left, height: bottom - top })
        .png()
        .toFile(panelPath);
      panels.push({ panelPath, source, row, column, width: right - left, height: bottom - top });
    }
  }
  return { width, height, panels };
}

async function main() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const shots = manifest.scenes.flatMap((scene) => scene.shots || []);
  if (shots.length !== 336) throw new Error(`Expected 336 manifest shots, got ${shots.length}`);

  fs.mkdirSync(outputRoot, { recursive: true });
  const cropped = [];
  for (let sheetIndex = 0; sheetIndex < sheetNames.length; sheetIndex += 1) {
    const source = path.join(sheetRoot, sheetNames[sheetIndex]);
    if (!fs.existsSync(source)) throw new Error(`Missing contact sheet ${source}`);
    const sheetDir = path.join(outputRoot, `sheet-${String(sheetIndex + 1).padStart(2, "0")}`);
    fs.mkdirSync(sheetDir, { recursive: true });
    const result = await cropSheet(source, sheetDir);
    for (const panel of result.panels) cropped.push(panel);
  }
  if (cropped.length !== shots.length) throw new Error(`Expected ${shots.length} crops, got ${cropped.length}`);

  const client = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: project, error: readError } = await client
    .from("projects")
    .select("id,updated_at,script,generation,store")
    .eq("id", projectId)
    .single();
  if (readError) throw readError;

  const idsFromScript = imageIds(project.script);
  if (idsFromScript.length !== shots.length) {
    throw new Error(`Project script has ${idsFromScript.length} images, manifest has ${shots.length}`);
  }

  const generation = { ...(project.generation || {}) };
  const media = [...(project.store?.media || [])];
  const uploaded = [];
  for (let index = 0; index < idsFromScript.length; index += 1) {
    const localPath = cropped[index].panelPath;
    const body = fs.readFileSync(localPath);
    const objectPath = `assets/upload/${projectId}/codex-contact-sheet-v1/frame-${String(index + 1).padStart(3, "0")}.png`;
    const { error } = await client.storage.from("blob").upload(objectPath, body, {
      contentType: "image/png",
      upsert: true,
      cacheControl: "31536000",
    });
    if (error) throw new Error(`Upload failed for frame ${index + 1}: ${error.message}`);
    const url = publicUrl(supabaseUrl, objectPath);
    const existing = generation[idsFromScript[index]] || {};
    generation[idsFromScript[index]] = {
      status: "idle",
      startedAt: null,
      result: {
        ...(existing.result || {}),
        imageUrl: url,
        durationSec: Number(existing.result?.durationSec || 0),
        costUsd: Number(existing.result?.costUsd || 0),
        uploaded: false,
        visualReview: existing.result?.visualReview || "pending",
      },
      error: null,
      resultInputs: existing.resultInputs || {
        prompt: shots[index].visual || "",
        attributes: {},
        reads: {},
        dependencies: {},
      },
      connectorType: "image",
      pinned: Boolean(existing.pinned),
    };
    uploaded.push({
      index: index + 1,
      elementId: idsFromScript[index],
      url,
      sha256: sha256(body),
      bytes: body.length,
      sourceSheet: sheetNames[Math.floor(index / 12)],
    });
  }

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await client
    .from("projects")
    .update({ generation, store: { ...(project.store || {}), media }, updated_at: now })
    .eq("id", projectId)
    .eq("updated_at", project.updated_at)
    .select("id,updated_at")
    .maybeSingle();
  if (updateError) throw updateError;
  if (!updated) throw new Error("Project changed during image attach; no update was applied");

  const report = {
    status: "PASS",
    projectId,
    sheets: sheetNames.length,
    panelsPerSheet: 12,
    attachedImages: uploaded.length,
    voicePreserved: Object.values(project.generation || {}).filter((item) => item?.result?.audioUrl).length,
    updatedAt: updated.updated_at,
    crops: uploaded,
  };
  fs.writeFileSync(path.join(outputRoot, "attach-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    status: report.status,
    projectId,
    sheets: report.sheets,
    attachedImages: report.attachedImages,
    voicePreserved: report.voicePreserved,
    report: path.join(outputRoot, "attach-report.json"),
  }, null, 2));
}

main().catch((error) => {
  console.error(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
