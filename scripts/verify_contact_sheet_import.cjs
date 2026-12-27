#!/usr/bin/env node
const crypto = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");

const projectId = "dc0759bd-2e5e-4dcf-92cc-86aa28206136";
const sha256 = (buffer) => crypto.createHash("sha256").update(buffer).digest("hex");

(async () => {
  const client = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false } },
  );
  const { data: project, error } = await client
    .from("projects")
    .select("id,updated_at,script,store")
    .eq("id", projectId)
    .single();
  if (error) throw error;

  const media = project.store.media.filter((item) =>
    item.name.startsWith("Watchtower reference"),
  );
  const checks = [];
  for (const item of media) {
    const response = await fetch(item.url);
    const body = Buffer.from(await response.arrayBuffer());
    checks.push({
      name: item.name,
      status: response.status,
      bytes: body.length,
      sha256: sha256(body),
    });
  }
  console.log(JSON.stringify({
    projectId: project.id,
    updatedAt: project.updated_at,
    mediaCount: project.store.media.length,
    importedMedia: media.length,
    fluxReferences: (project.script.match(/FLUX\.2 Klein 4B Distilled/g) || []).length,
    codexReferences: (project.script.match(/Codex ImageGen/g) || []).length,
    checks,
  }, null, 2));
})().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
});
