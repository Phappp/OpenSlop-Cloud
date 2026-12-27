"use client";

import { useStore } from "zustand";
import {
	useOptionalProjectStoreHandle,
	useProjectStoreHandle,
} from "./project-store-provider";
import { createProjectStore, type ProjectContext } from "./store";

const EMPTY_PROJECT_STORE = createProjectStore();

export function useProject<T>(selector: (state: ProjectContext) => T): T {
	const store = useProjectStoreHandle();
	return useStore(store, selector);
}

/** A provider-tolerant project selector for isolated component previews/tests. */
export function useOptionalProject<T>(
	selector: (state: ProjectContext) => T,
	fallback: T,
): T {
	const provided = useOptionalProjectStoreHandle();
	const store = provided ?? EMPTY_PROJECT_STORE;
	const selected = useStore(store, selector);
	return provided ? selected : fallback;
}
