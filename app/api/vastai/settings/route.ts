import { NextResponse } from "next/server";
import { createSessionRouteHandler } from "@/lib/api/route-handler";
import { withSession } from "@/lib/api/with-auth";
import { createClient } from "@/lib/supabase/server";
import {
	DEFAULT_VASTAI_SETTINGS,
	settingsFromRow,
	settingsToRow,
	VASTAI_SETTINGS_SCHEMA,
} from "@/lib/vastai/settings";

export async function GET() {
	return withSession("Vast.ai settings read", async (user) => {
		const { data, error } = await (await createClient())
			.from("vastai_settings")
			.select("*")
			.eq("user_id", user.id)
			.maybeSingle();
		if (error) {
			return NextResponse.json({
				settings: DEFAULT_VASTAI_SETTINGS,
				persisted: false,
			});
		}
		return NextResponse.json({
			settings: settingsFromRow(data),
			persisted: !!data,
		});
	});
}

export const PUT = createSessionRouteHandler({
	schema: VASTAI_SETTINGS_SCHEMA,
	label: "Vast.ai settings save",
	handle: async ({ user, input }) => {
		const { data, error } = await (await createClient())
			.from("vastai_settings")
			.upsert(settingsToRow(user.id, input), { onConflict: "user_id" })
			.select("*")
			.single();
		if (error)
			throw new Error(`Failed to save Vast.ai settings: ${error.message}`);
		return NextResponse.json({
			settings: settingsFromRow(data),
			persisted: true,
		});
	},
});
