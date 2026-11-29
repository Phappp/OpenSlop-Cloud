import { createAssetRouteHandler } from "@/lib/api/asset-routes";
import { LOCAL } from "@/lib/api/route-families";

export const POST = createAssetRouteHandler(LOCAL, "image");
