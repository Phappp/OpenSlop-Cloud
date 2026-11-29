import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadRuntimeConfig } from "@/lib/runtime-config";

let client: SupabaseClient | undefined;
let clientPromise: Promise<SupabaseClient> | undefined;

/** Browser-only client. Runtime config is validated before construction. */
export function createClient(): Promise<SupabaseClient> {
	if (client) return Promise.resolve(client);

	if (!clientPromise) {
		clientPromise = loadRuntimeConfig()
			.then(({ supabaseUrl, supabaseAnonKey }) => {
				client ??= createBrowserClient(supabaseUrl, supabaseAnonKey);
				return client;
			})
			.catch((error: unknown) => {
				clientPromise = undefined;
				throw error;
			});
	}

	return clientPromise;
}
