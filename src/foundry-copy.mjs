/****************************************************************************************************/
/*********** CODE CLONED AND MODIFIED FROM 'foundry.mjs' TO ACCESS INTERNAL FUNCTIONALITY ***********/
/****************************************************************************************************/

/**
 * Get the Wall document class in a version-safe way.
 * @returns {typeof foundry.documents.WallDocument}
 */
export function getWallDocumentClass() {
	return foundry.utils.getDocumentClass?.("Wall")
		?? CONFIG.Wall?.documentClass
		?? foundry.documents.WallDocument;
}

/**
 * Remove fields from wall data that must never be copied onto a preview or new wall.
 * @param {object} data
 * @returns {object}
 */
function stripWallData(data) {
	data = foundry.utils.deepClone(data ?? {});
	delete data._id;
	delete data.c;
	delete data._stats;
	return data;
}

/**
 * V14+: Wall types (door, window, terrain, ...) are now presets of the Wall Palette rather than
 * separate scene-control tools. The palette also carries the Scene Level(s) new walls belong to.
 * @returns {object|null} The palette's creation data, or null if there is no palette (V13).
 */
function getPaletteWallData() {
	const layer = canvas?.walls;
	/**@type {object|undefined}*/ let data;
	try { data = layer?.paletteCreateData; } catch { data = undefined; }
	if (!data || foundry.utils.isEmpty(data)) {
		const WallPalette = foundry.applications?.sheets?.palette?.WallPalette
			?? foundry.applications?.sheets?.WallPalette;
		data = WallPalette?.createData;
	}
	if ((!data || foundry.utils.isEmpty(data)) && game.settings.settings.has("core.wallPalette")) {
		try { data = game.settings.get("core", "wallPalette"); } catch { data = undefined; }
	}
	if (!data || foundry.utils.isEmpty(data)) return null;
	data = stripWallData(data);
	if (data.levels instanceof Set) data.levels = Array.from(data.levels);
	// If the palette doesn't specify a level, place the walls on the level currently being viewed
	const hasLevelsField = !!getWallDocumentClass().schema?.fields?.levels;
	if (hasLevelsField && (!Array.isArray(data.levels) || data.levels.length === 0) && canvas?.level?.id)
		data.levels = [canvas.level.id];
	return data;
}

/**
 * V13 behaviour: translate the active wall tool into wall data.
 * @returns {object}
 */
function getLegacyWallData() {
	const SENSE = CONST.EDGE_SENSE_TYPES ?? CONST.WALL_SENSE_TYPES;
	const MOVE = CONST.EDGE_MOVEMENT_TYPES ?? CONST.WALL_MOVEMENT_TYPES ?? SENSE;
	const tool = game.activeTool;
	const layer = canvas?.walls;
	// Using the clone tool (V13 only)
	if (tool === "clone" && layer?._cloneType) return stripWallData(layer._cloneType);
	// Default wall data
	const wallData = {
		light: SENSE.NORMAL,
		sight: SENSE.NORMAL,
		sound: SENSE.NORMAL,
		move: MOVE.NORMAL,
		door: CONST.WALL_DOOR_TYPES.NONE
	};
	// Tool-based wall restriction types
	switch (tool) {
		case "invisible":
			wallData.sight = wallData.light = wallData.sound = SENSE.NONE; break;
		case "terrain":
			wallData.sight = wallData.light = wallData.sound = SENSE.LIMITED; break;
		case "ethereal":
			wallData.move = MOVE.NONE; wallData.sound = SENSE.NONE; break;
		case "doors":
			wallData.door = CONST.WALL_DOOR_TYPES.DOOR; break;
		case "secret":
			wallData.door = CONST.WALL_DOOR_TYPES.SECRET; break;
		case "window": {
			const d = canvas.dimensions.distance;
			wallData.sight = wallData.light = SENSE.PROXIMITY;
			wallData.threshold = { light: 2 * d, sight: 2 * d, attenuation: true };
			break;
		}
	}
	return wallData;
}

/**
 * Returns the wall data that newly created walls should use, based on the Wall Palette (V14+)
 * or the active wall tool (V13).
 * @type {()=>import("./types").WallData}
 */
function getWallDataFromActiveTool() {
	return getPaletteWallData() ?? getLegacyWallData();
}

export {
	getWallDataFromActiveTool,
};
