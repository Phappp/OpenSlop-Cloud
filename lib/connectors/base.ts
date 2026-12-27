import { AttributeSchema } from "./attributes/schema";
import { AssetBundle } from "@/lib/api/asset-bundle";
import {
	runAfterGenerate,
	runBeforeGenerate,
	runOnError,
	runTransformPrompt,
} from "./plugins";
import type {
	Connector,
	ConnectorPlugin,
	ConnectorType,
	ModelRef,
	PluginContext,
	ResolvedConnectorConfig,
} from "./types";

export abstract class BaseConnector<
	TParams extends { prompt: string } = { prompt: string },
	TResult = unknown,
> implements Connector {
	abstract readonly type: ConnectorType;
	protected plugins: ConnectorPlugin[];
	protected readonly model: ModelRef;

	/**
	 * Attribute schema for this connector type and model. Types with no
	 * element-settings UI (e.g. llm) inherit this empty default. For per-model
	 * sets, override and branch on the provider and model.
	 */
	static attributesFor(_model: ModelRef): AttributeSchema {
		return AttributeSchema.from([]);
	}

	constructor(config: ResolvedConnectorConfig) {
		this.plugins = config.plugins ?? [];
		this.model = config.model;
	}

	protected async prepareParams(
		params: TParams,
		ctx: PluginContext,
	): Promise<TParams> {
		const prompt = await runTransformPrompt(this.plugins, params.prompt, ctx);
		return runBeforeGenerate(
			this.plugins,
			{ ...params, ...this.model, prompt },
			ctx,
		);
	}

	async generate(params: TParams, ctx: PluginContext = {}): Promise<TResult> {
		try {
			// Plugins build character/reference payloads from dependency results.
			// Load the browser's runtime object-store URL before those plugins run,
			// otherwise a local bundle can be serialized as a relative `/assets/...`
			// path and fail request validation in the next job.
			await AssetBundle.ensureRuntimeBaseUrl();
			const prepared = await this.prepareParams(params, ctx);
			const result = await this._generate(prepared, ctx.signal);
			return await runAfterGenerate(this.plugins, result, ctx);
		} catch (error) {
			await runOnError(this.plugins, error, ctx);
			throw error;
		}
	}

	protected abstract _generate(
		params: TParams,
		signal?: AbortSignal,
	): Promise<TResult>;
}
