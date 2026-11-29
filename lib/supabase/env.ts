import { requiredEnv } from "@/lib/env";
import { readRuntimeEnv } from "@/lib/runtime-env";

export const supabaseUrl = () =>
	requiredEnv(
		"OPENSLOP_RUNTIME_SUPABASE_URL",
		readRuntimeEnv("OPENSLOP_RUNTIME_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"),
	);

export const supabaseAnonKey = () =>
	requiredEnv(
		"OPENSLOP_RUNTIME_SUPABASE_ANON_KEY",
		readRuntimeEnv(
			"OPENSLOP_RUNTIME_SUPABASE_ANON_KEY",
			"NEXT_PUBLIC_SUPABASE_ANON_KEY",
		),
	);

export const supabaseSecretKey = () =>
	requiredEnv(
		"OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY",
		readRuntimeEnv(
			"OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY",
			"SUPABASE_SECRET_KEY",
		),
	);
