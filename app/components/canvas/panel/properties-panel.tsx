"use client";

import { SelectField } from "@/components/ui/select-field";
import startCase from "lodash/startCase";
import { TRANSITION_TYPES } from "@/lib/render/transitions";
import { useProject } from "@/lib/project/use-project";
import { useVideoSetting } from "@/lib/project/use-video-setting";
import { PanelCard, PanelField } from "./panel-card";

const OPTIONS = TRANSITION_TYPES.map((value) => ({
	value,
	label: startCase(value),
}));

export function PropertiesPanel() {
	const transitionType = useVideoSetting("transitionType");
	const storyPacing = useVideoSetting("storyPacing");
	const updateVideoSettings = useProject((state) => state.updateVideoSettings);

	return (
		<PanelCard title="Transition">
			<PanelField label="Transition">
				<SelectField
					value={transitionType}
					options={OPTIONS}
					onChange={(value) => updateVideoSettings({ transitionType: value })}
					ariaLabel="Transition"
				/>
			</PanelField>
			<label className="flex items-center gap-2 text-xs">
				<input
					type="checkbox"
					checked={!!storyPacing && transitionType === "none"}
					disabled={transitionType !== "none"}
					onChange={(event) =>
						updateVideoSettings({ storyPacing: event.target.checked })
					}
				/>
				Nhịp kể chuyện · ngắt câu và zoom nhẹ ảnh tĩnh{" "}
				{transitionType !== "none" && "(chọn None)"}
			</label>
		</PanelCard>
	);
}
