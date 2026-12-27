"use client";

import type { ReactNode } from "react";
import { createRequiredContext } from "@/lib/components/create-required-context";
import type { ProjectStore } from "./store";

const [
	ProjectStoreContext,
	useProjectStoreHandle,
	useOptionalProjectStoreHandle,
] = createRequiredContext<ProjectStore>("ProjectStoreProvider");
export { useProjectStoreHandle, useOptionalProjectStoreHandle };

export function ProjectStoreProvider({
	store,
	children,
}: {
	store: ProjectStore;
	children: ReactNode;
}) {
	return <ProjectStoreContext value={store}>{children}</ProjectStoreContext>;
}
