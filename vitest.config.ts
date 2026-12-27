import { defineConfig, configDefaults } from "vitest/config";
import path from "path";

export default defineConfig({
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "."),
		},
	},
	test: {
		// Dynamic Next route imports need more than Vitest's 5s default on Windows
		// cold starts; this does not change production request timeouts.
		testTimeout: 30_000,
		setupFiles: ["./vitest.setup.ts"],
		mockReset: true,
		restoreMocks: true,
		unstubEnvs: true,
		unstubGlobals: true,
		exclude: [...configDefaults.exclude, "e2e/**"],
		coverage: {
			provider: "v8",
			reporter: ["text", "json-summary"],
			include: ["lib/**", "app/api/**"],
			thresholds: {
				statements: 86,
				branches: 83,
				functions: 84,
				lines: 87,
			},
		},
	},
});
