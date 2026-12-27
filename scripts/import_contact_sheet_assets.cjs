#!/usr/bin/env node
/* Import deterministic local contact-sheet outputs into one project.
 * This script never calls an image model and never provisions a GPU.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");

const projectId = process.env.OPENSLOP_PROJECT_ID || "dc0759bd-2e5e-4dcf-92cc-86aa28206136";
const manifestPath = path.resolve(
  process.env.CONTACT_SHEET_MANIFEST ||
    "tmp/watch-qc/contact-sheets-v5/crop-manifest.json",
);

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function publicUrl(baseUrl, objectPath) {
  return `${baseUrl.replace(/\/$/, "")}/storage/v1/object/public/blob/${objectPath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}

function countOccurrences(text, value) {
  return text.split(value).length - 1;
}

async function main() {
  const url = required("SUPABASE_URL");
  const key = required("SUPABASE_SERVICE_ROLE_KEY");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.project_id !== projectId) {
    throw new Error(`Manifest project ${manifest.project_id} does not match ${projectId}`);
  }
  const isLocal = manifest.generator === "local-compositor" && manifest.model_calls === 0;
  const isImageGenAtlas = manifest.generator === "imagegen-atlas-cropper" && manifest.model_calls === 1;
  if (!isLocal && !isImageGenAtlas) {
    throw new Error("Refusing to import an unknown or unverified reference manifest");
  }
  if (manifest.panels_per_sheet !== 12 || !["3x4", "4x3"].includes(manifest.grid?.join("x"))) {
    throw new Error("Expected a 3x4 or 4x3 contact sheet with exactly 12 panels");
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id,updated_at,script,store,generation")
    .eq("id", projectId)
    .maybeSingle();
  if (projectError) throw new Error(`project read failed: ${projectError.message}`);
  if (!project) throw new Error(`project not found: ${projectId}`);

  const { data: activeJobs, error: jobsError } = await supabase
    .from("jobs")
    .select("id,status")
    .eq("project_id", projectId)
    .in("status", ["pending", "queued", "processing", "running"]);
  if (!jobsError && activeJobs?.length) {
    throw new Error(`refusing to mutate project with ${activeJobs.length} active job(s)`);
  }

  const backupPath = path.resolve(path.dirname(manifestPath), "project-before-import.json");
  fs.writeFileSync(backupPath, JSON.stringify(project, null, 2), "utf8");

  const sheet = manifest.sheets[0];
  const version = isImageGenAtlas ? "imagegen-atlas-v1" : "contact-sheets-v5";
  const prefix = isImageGenAtlas ? "AI-generated reference" : "Watchtower reference";
  const files = [
    {
      localPath: sheet.path,
      objectPath: `assets/upload/${projectId}/${version}/${path.basename(sheet.path)}`,
      name: `${prefix} atlas 001`,
      panelId: null,
    },
    ...manifest.panels.map((panel) => ({
      localPath: panel.crop_path,
      objectPath: `assets/upload/${projectId}/${version}/crops/${path.basename(panel.crop_path)}`,
      name: `${prefix} panel ${String(panel.panel_index).padStart(3, "0")}`,
      panelId: panel.panel_id,
      expectedSha256: panel.output_sha256,
    })),
  ];

  const imported = [];
  for (const file of files) {
    const body = fs.readFileSync(file.localPath);
    const digest = sha256(body);
    if (file.expectedSha256 && digest !== file.expectedSha256) {
      throw new Error(`checksum mismatch before upload: ${file.localPath}`);
    }
    const { error } = await supabase.storage.from("blob").upload(file.objectPath, body, {
      contentType: "image/png",
      upsert: true,
      cacheControl: "31536000",
    });
    if (error) throw new Error(`upload failed for ${file.objectPath}: ${error.message}`);
    imported.push({
      name: file.name,
      kind: "image",
      url: publicUrl(url, file.objectPath),
      uploaded: true,
      createdAt: new Date().toISOString(),
      contactSheet: true,
      panelId: file.panelId,
      sha256: digest,
    });
  }

  const oldScript = project.script || "";
  const oldModelCount = countOccurrences(oldScript, "FLUX.2 Klein 4B Distilled");
  const newScript = oldScript
    .replaceAll('provider="vastai" model="FLUX.2 Klein 4B Distilled"', 'provider="codex" model="Codex ImageGen"')
    .replaceAll('provider="vastai" model="FLUX.2 Klein 4B Distilled FP8"', 'provider="codex" model="Codex ImageGen"');
  const newModelCount = countOccurrences(newScript, "Codex ImageGen");
  const store = {
    ...project.store,
    models: {
      ...(project.store?.models || {}),
      image: { provider: "codex", model: "Codex ImageGen" },
    },
    media: [...(project.store?.media || []), ...imported.map(({ name, kind, url, uploaded, createdAt }) => ({
      name,
      kind,
      url,
      uploaded,
      createdAt,
    }))],
  };
  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("projects")
    .update({ script: newScript, store, updated_at: now })
    .eq("id", projectId)
    .eq("updated_at", project.updated_at)
    .select("id,updated_at")
    .maybeSingle();
  if (updateError) throw new Error(`project update failed: ${updateError.message}`);
  if (!updated) throw new Error("project changed during import; no update was applied");

  fs.writeFileSync(
    path.resolve(path.dirname(manifestPath), "import-report.json"),
    JSON.stringify(
      {
        status: "PASS",
        projectId,
        modelCalls: manifest.model_calls,
        uploadedFiles: imported.length,
        uploadedBytes: files.reduce((sum, file) => sum + fs.statSync(file.localPath).size, 0),
        oldFluxModelReferences: oldModelCount,
        newCodexModelReferences: newModelCount,
        backupPath,
        mediaUrls: imported.map(({ name, url, panelId, sha256: digest }) => ({ name, url, panelId, sha256: digest })),
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(JSON.stringify({
    status: "PASS",
    projectId,
    modelCalls: manifest.model_calls,
    uploadedFiles: imported.length,
    oldFluxModelReferences: oldModelCount,
    newCodexModelReferences: newModelCount,
    mediaCount: store.media.length,
    backupPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
});
