import type { NextConfig } from "next";
import { BLOB_BASE_URL } from "./lib/blob";

// Only the committed fixture host is known at build time. Runtime Supabase
// media is rendered outside next/image; do not freeze local endpoint env here.
const blobPatterns = [new URL(`${BLOB_BASE_URL}/**`)];
const localBlobPatterns =
	process.env.OPENSLOP_RUNTIME_LOCAL_MODE === "1"
		? [
				{
					protocol: "http" as const,
					hostname: "127.0.0.1",
					port: "29011",
					pathname: "/**",
				},
				{
					protocol: "http" as const,
					hostname: "localhost",
					port: "29011",
					pathname: "/**",
				},
			]
		: [];

const SECURITY_HEADERS = [
	{ key: "X-Content-Type-Options", value: "nosniff" },
	{ key: "X-Frame-Options", value: "SAMEORIGIN" },
	{
		key: "Strict-Transport-Security",
		value: "max-age=63072000; includeSubDomains; preload",
	},
	{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
	devIndicators: { position: "bottom-right" },
	// Loads its per-platform compositor binary at runtime
	serverExternalPackages: ["@remotion/renderer"],
	images: {
		remotePatterns: [...blobPatterns, ...localBlobPatterns],
		// Dynamic local object URLs are not passed through next/image.
		dangerouslyAllowLocalIP: process.env.OPENSLOP_RUNTIME_LOCAL_MODE === "1",
	},
	experimental: {
		agentUpgrade: "security",
		optimizePackageImports: [
			"radix-ui",
			"@dnd-kit/core",
			"@dnd-kit/sortable",
			"@dnd-kit/utilities",
			"lodash",
		],
	},
	async headers() {
		return [{ source: "/:path*", headers: SECURITY_HEADERS }];
	},
};

const loadConfig = async (): Promise<NextConfig> => {
	if (process.env.ANALYZE !== "true") return nextConfig;
	const { default: withBundleAnalyzer } = await import("@next/bundle-analyzer");
	return withBundleAnalyzer({ enabled: true })(nextConfig);
};

export default loadConfig;
