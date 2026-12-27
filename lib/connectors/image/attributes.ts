import { Image } from "@/components/ui/icon";
import { noxViews } from "../nox-view";
import { AttributeSchema } from "../attributes/schema";
import {
	formatDef,
	motionDef,
	OWN_MODEL_DEFS,
	resolutionDef,
} from "../attributes/common";
import { referenceImagesDef } from "../attributes/reference-images";
import { modelEntry } from "../models";
import type { ModelRef } from "../types";

export const imageAttributesFor = (model: ModelRef) =>
	AttributeSchema.from([
		...OWN_MODEL_DEFS,
		referenceImagesDef,
		{
			key: "noxView",
			label: "Nox reference angle",
			hidden: true,
			edit: { kind: "enum", value: noxViews, icon: Image },
		},
		resolutionDef(modelEntry("image", model).resolutions),
		formatDef,
		motionDef,
		{ key: "cutAtWord", label: "Narration cut word", hidden: true },
	]);
