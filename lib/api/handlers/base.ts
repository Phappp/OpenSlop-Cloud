import { vendorParams } from "@/lib/connectors/models";
import { isLocalProvider } from "@/lib/connectors/provider-catalog";
import type { ModelRef } from "@/lib/connectors/types";
import type { ProviderType } from "@/lib/providers/types";
import type { BundleResponse } from "../asset-bundle";
import type { AssetJobConnectorType, JobRow } from "../jobs";
import { providerForPick } from "../route-families";

export type JobRequest<TReq extends ModelRef = ModelRef> = {
	id?: string;
	user_id: string;
	project_id?: string | null;
	connector_type: AssetJobConnectorType;
	request: TReq;
};

export const providerForJob = <K extends ProviderType>(
	type: K,
	job: JobRequest,
) =>
	providerForPick(
		job.user_id,
		type,
		job.request,
		isLocalProvider(job.request.provider) && job.id && job.project_id
			? {
					jobId: job.id,
					userId: job.user_id,
					projectId: job.project_id,
				}
			: undefined,
	);

export const jobVendorParams = <TReq extends ModelRef>(job: JobRequest<TReq>) =>
	vendorParams(job.connector_type, job.request);

export type ProcessOutcome<TMeta = Record<string, unknown>> =
	| {
			kind: "completed";
			result: BundleResponse;
			costUsd: number;
			metadata?: TMeta;
	  }
	| { kind: "pending"; metadata: TMeta };

export type TypedJobRow<TReq, TMeta> = Omit<
	JobRow,
	"request" | "metadata" | "connector_type"
> & {
	connector_type: AssetJobConnectorType;
	request: TReq;
	metadata: TMeta;
};

export interface JobHandler<
	TReq = Record<string, unknown>,
	TMeta = Record<string, unknown>,
> {
	process(job: TypedJobRow<TReq, TMeta>): Promise<ProcessOutcome<TMeta>>;
}
