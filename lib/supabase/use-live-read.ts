"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import debounce from "lodash/debounce";
import { useEffect, useEffectEvent, useState } from "react";
import { createClient } from "./client";

type Watch = { table: string; filter?: string };

/** Undefined until the first read lands; reads again whenever a watched table changes. */
export function useLiveRead<T>(
	read: (supabase: SupabaseClient) => Promise<T>,
	watches: Watch[],
): T | undefined {
	const [value, setValue] = useState<T>();
	const readLatest = useEffectEvent(read);
	const watchKey = JSON.stringify(watches);

	useEffect(() => {
		let cancelled = false;
		let supabase: SupabaseClient | undefined;
		let reloadSoon: ReturnType<typeof debounce> | undefined;
		let channel: ReturnType<SupabaseClient["channel"]> | undefined;

		const initialize = async () => {
			const client = await createClient();
			if (cancelled) return;
			supabase = client;
			const reload = () =>
				readLatest(client)
					.then((next) => {
						if (!cancelled) setValue(next);
					})
					.catch((error: unknown) => console.error("Live read failed", error));
			const debouncedReload = debounce(reload, 1000, { maxWait: 1000 });
			reloadSoon = debouncedReload;
			void reload();
			// Row-level security already limits these to the user's own rows.
			const watched: Watch[] = JSON.parse(watchKey);
			channel = watched.reduce(
				(subscribed, watch) =>
					subscribed.on(
						"postgres_changes",
						{ event: "*", schema: "public", ...watch },
						debouncedReload,
					),
				client.channel(`live:${crypto.randomUUID()}`),
			);
			// supabase-js can join before the session loads and never resend the token.
			void client.realtime.setAuth().then(() => {
				if (!cancelled) channel?.subscribe();
			});
		};
		void initialize().catch((error: unknown) =>
			console.error("Live read failed", error),
		);
		return () => {
			cancelled = true;
			reloadSoon?.cancel();
			if (supabase && channel) void supabase.removeChannel(channel);
		};
	}, [watchKey]);

	return value;
}
