import { requireClone } from "./clone-policy";
import type { Voice } from "@/lib/project/types";
import { BaseConnector } from "../base";
import type { AssetResult, ConnectorGenerateParams } from "../types";
export type VoiceGenerateParams = ConnectorGenerateParams &
	Omit<Voice, "provider" | "model">;

export class HttpVoiceConnector extends BaseConnector<
	VoiceGenerateParams,
	AssetResult
> {
	readonly type = "voice" as const;
	protected async _generate(params: VoiceGenerateParams): Promise<AssetResult> {
		return {
			voiceId: requireClone(
				this.model.provider,
				params.pickedVoiceId,
				params.language,
			),
			durationSec: 0,
		};
	}
}
