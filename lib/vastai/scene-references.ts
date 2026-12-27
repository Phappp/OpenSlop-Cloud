import type { ImageGenerateParams } from "@/lib/connectors/types";
import { referencedNames, renderPrompt } from "@/lib/connectors/name-refs";
import { noxFolder, noxView } from "@/lib/connectors/nox-view";

export function sceneReferences(
	params: Pick<
		ImageGenerateParams,
		"prompt" | "characterAssets" | "referenceImages"
	>,
) {
	const tags = referencedNames(params.prompt);
	const empty =
		/\b(no people|no characters?|uninhabited|empty landscape|empty establishing shot)\b|không có người/i.test(
			params.prompt,
		);
	const hero = /^(Protagonist|Nox)$/i;
	const assets = (params.characterAssets ?? []).filter(
		(a) =>
			a.avatarUrl &&
			!(empty && hero.test(a.name)) &&
			(tags.includes(a.name) ||
				(hero.test(a.name) && /\b(Nox|Protagonist)\b/i.test(params.prompt))),
	);
	const stockHero = (url: string) =>
		url.includes(noxFolder) || url.endsWith("/nox-single.png");
	const candidates = (params.referenceImages ?? []).filter(stockHero);
	const angle =
		candidates.find((url) =>
			url.endsWith(noxFolder + noxView(params.prompt) + ".png"),
		) ?? candidates[0];
	const refs = (params.referenceImages ?? []).filter(
		(url) =>
			!(
				stockHero(url) &&
				(url !== angle || assets.some((a) => hero.test(a.name)))
			) &&
			!(
				stockHero(url) &&
				(empty ||
					assets.some((a) => a.avatarUrl?.includes(noxFolder)) ||
					!/\b(Nox|Protagonist)\b/i.test(params.prompt))
			) &&
			(!/\/nox-(single|character-sheet(-clean)?|v1-character-sheet)\.png/i.test(
				url,
			) ||
				(!empty && /\b(Nox|Protagonist)\b/i.test(params.prompt))) &&
			!(params.characterAssets ?? []).some(
				(a) => a.avatarUrl === url && !assets.includes(a),
			),
	);
	const isTowerView = (url: string) =>
		/\/watchtower-(?:30|365)-days\/watchtower-(exterior|interior|overlook)\.png$/.test(
			url,
		);
	const watch = refs.filter(isTowerView);
	// A location chip can supply the viewpoint without a second reference tile.
	if (!watch.length) {
		for (const { avatarUrl } of assets) {
			if (avatarUrl && isTowerView(avatarUrl)) watch.push(avatarUrl);
		}
	}
	// A single selected viewpoint wins over incidental words in the shot.
	const view =
		watch.length === 1
			? watch[0]?.match(/watchtower-(\w+)\.png/)?.[1]
			: /\b(inside (?:the |a )?(?:small |wooden )*cabin|interior|in the cabin|cabin floor|cabin room|on a rough wooden table|from inside)\b/i.test(
						params.prompt,
				  )
				? "interior"
				: /\b(deck|balcony|overlook)\b/i.test(params.prompt)
					? "overlook"
					: /\b(watchtower|tower|at the foot|exterior)\b/i.test(params.prompt)
						? "exterior"
						: undefined;
	const background = watch.find((url) => url.includes("watchtower-" + view));
	// The project can also tag the same stock exterior via its uploaded copy.
	// Keep the explicit exterior for wide shots, substitute the corresponding
	// viewpoint on deck/inside, and never displace an unrelated custom location.
	const tower = assets.find(
		(a) =>
			a.name === "Watchtower" &&
			a.avatarUrl?.endsWith("/watchtower-exterior.png"),
	);
	const named = assets
		.map((a) =>
			a === tower && background && view !== "exterior"
				? { ...a, avatarUrl: background }
				: a,
		)
		.sort((a, b) => Number(hero.test(b.name)) - Number(hero.test(a.name)));
	const urls = [
		...new Set([
			...named.flatMap((a) => (a.avatarUrl ? [a.avatarUrl] : [])),
			...(background && !tower ? [background] : []),
			...refs.filter((url) => !watch.includes(url)),
		]),
	].slice(0, 3);
	if (tags.length > 3)
		throw new Error("FLUX supports up to three named references per scene");
	const backgroundIndex = urls.indexOf(
		tower && view === "exterior" ? (tower.avatarUrl ?? "") : (background ?? ""),
	);
	const rear = urls.some(
		(url) =>
			url.endsWith(noxFolder + "back.png") ||
			url.endsWith(noxFolder + "winter/back.png"),
	);
	let source =
		rear || empty
			? params.prompt.replace(
					"with a round ivory face, short messy black hair, thin black limbs, bold clean black outlines",
					"with bold clean black outlines",
				)
			: params.prompt;
	if (empty)
		source = source.replace(
			/\bSimple 2D stickman winter storytelling,/gi,
			"Simple 2D winter illustration,",
		);
	if (empty || rear)
		source = source.replace(
			/round ivory face, short slightly messy black hair with a side-swept fringe, thin black limbs, /gi,
			"",
		);
	source = source.replace(
		/(2D stickman storytelling animation,[^.]+\.)([\s\S]+?)\1/i,
		"$1$2",
	);
	const prompt = renderPrompt(source, (name) => {
		if (empty && hero.test(name)) return "";
		const asset = named.find((a) => a.name === name);
		const index = asset?.avatarUrl ? urls.indexOf(asset.avatarUrl) : -1;
		return index < 0 ? name : name + " (image " + (index + 1) + ")";
	});
	// Match the carried object in its own clause. A separate sack on the
	// ground must not be lifted just because someone holds a different prop.
	const carriedSack =
		!empty &&
		/\b(?:holds?|holding|carr(?:y|ies|ying))\s+(?:(?:a|the|one|his|her|small|tied|heavy|rice|burlap|cloth|canvas)\s+)*sack\b/i.test(
			prompt,
		);
	const bindings = urls.map((url, i) => {
		const asset = named.find((a) => a.avatarUrl === url);
		const name = asset?.name;
		return {
			slot: i + 1,
			id: name ?? "reference-" + (i + 1),
			assetId: asset?.assetId,
			role:
				asset?.role ??
				(stockHero(url) || hero.test(name ?? "")
					? "identity/outfit"
					: watch.includes(url) || name === "Watchtower"
						? "environment"
						: name
							? "named asset"
							: "reference"),
		};
	});
	// Bind each uploaded image to its visible role rather than letting a location
	// or a second actor become another example of the first character.
	const detail = /\b(?:close insert|macro shot|object detail)\b/i.test(prompt);
	const directions = bindings.flatMap(({ slot, role, id }) => {
		if (rear && hero.test(id))
			return [
				"Image " +
					slot +
					": match only the rear silhouette, black hair and outfit of the subject.",
			];
		if (role === "identity" || role === "identity/outfit")
			return [
				"Image " +
					slot +
					": one distinct person. Match face, hair, body proportions, outfit colors and accessories only. Follow the shot pose.",
			];
		if (role === "environment")
			return [
				"Image " +
					slot +
					(detail
						? ": sample the materials and colors of the visible surface only. Keep the tight crop."
						: ": one continuous location. Match architecture, openings, furniture scale and perspective. Reframe for this shot."),
			];
		if (role === "prop")
			return [
				"Image " +
					slot +
					(empty
						? ": match object shape and scale on the supporting surface."
						: ": match object shape and size relative to the hand or supporting surface."),
			];
		return [];
	});
	const visibleAction = prompt.split(/\bFixed scale\b/i, 1)[0];
	const indoor = /\b(inside|interior|indoors)\b/i.test(visibleAction);
	// Legacy storyboards pasted the complete exterior scale bible even inside.
	// Scope only this known boilerplate. Leave user-written measurements intact.
	const shot = indoor
		? prompt.replace(
				"Fixed scale: 12m timber tower, four X-braced posts, deck at 8m, 1.2m rail walkway, access ladder left. Cabin",
				"Fixed scale: enclosed cabin interior. Cabin",
			)
		: prompt;
	const singleTower =
		!detail &&
		!indoor &&
		named.some((a) => a.name === "Watchtower") &&
		!/(?:\btowers\b|\bwatchtowers\b|\bsecond tower\b)/i.test(prompt);
	return {
		urls,
		bindings,
		prompt: [
			shot,
			singleTower
				? "One timber watchtower in the entire view. All posts, ladder and cabin belong to that same structure."
				: "",
			...directions,
			!empty && !detail && bindings.some((b) => b.role.startsWith("identity"))
				? "Keep the established head/body, limb, footwear and relative size ratios."
				: "",
			!detail && (named.length || background)
				? "Use a shared horizon and consistent vanishing points. Scale subjects by depth, with contact shadows and natural occlusion. Separate foreground action, midground supports and distant background."
				: "",
			!detail &&
			background &&
			!prompt.includes("Fixed scale") &&
			view === "exterior"
				? "Preserve four timber posts and cross-braces. Scale guide in adult heights: roof 6, deck 4, cabin width 2, door 1.15, window 0.55. Apply only to visible parts."
				: "",
			!detail &&
			background &&
			!prompt.includes("Fixed scale") &&
			view === "interior"
				? "Same cabin, adult height units: wall 1.45, door 1.15, window 0.55, desk 0.43, seat 0.26. Keep the floor plane fixed."
				: "",
			named.some((a) => hero.test(a.name))
				? "Preserve the character's identity, proportions and clothing. Draw one scene, never a turnaround sheet."
				: "",
			rear
				? "Seen from behind, show the back of the head and the silhouette."
				: "",
			!empty &&
			/(?:\b(hold(s|ing)?|carr(y|ies|ying)|grip(s|ping)?)\b|\b(cầm|xách)\s)/i.test(
				prompt,
			)
				? "Make the grip visible where the hand meets the object. Keep its outline separate from legs and footwear."
				: "",
			carriedSack &&
			!/\b(shoulder|back|ground|floor|table|resting|supporting)\b/i.test(prompt)
				? "Keep the sack above ground with the hand closed around its knot, clear of the legs."
				: "",
			!detail && background && backgroundIndex >= 0
				? "Image " +
					(backgroundIndex + 1) +
					" defines the " +
					view +
					" timber layout only. Use the scene description for season, ground cover, weather and light."
				: "",
		]
			.filter(Boolean)
			.join(" "),
	};
}
