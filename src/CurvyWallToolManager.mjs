/// <reference path="./types.d.ts" />
/// <reference path="./tools/ToolInputHandler.mjs" />

import { ToolMode } from './tools/BezierTool.mjs';
import CircleTool from './tools/CircleTool.mjs';
import RectangleTool from './tools/RectangleTool.mjs';
import CubicTool from './tools/CubicTool.mjs';
import QuadTool from './tools/QuadTool.mjs';
import PointMapper from './tools/PointMapper.mjs';
import SETTINGS from "../common/Settings.mjs";
import { getWallDataFromActiveTool, getWallDocumentClass } from './foundry-copy.mjs';

const { Wall } = foundry.canvas.placeables;

export const Mode = Object.freeze({
	None: 0,
	Cube: 1,
	Quad: 2,
	Circ: 3,
	Rect: 4
});

/**@type { { [key: number]: string } }*/
const MODE_NAMES = {};
MODE_NAMES[Mode.None] = 'undefined';
MODE_NAMES[Mode.Cube] = 'beziercube';
MODE_NAMES[Mode.Quad] = 'bezierquad';
MODE_NAMES[Mode.Circ] = 'beziercirc';
MODE_NAMES[Mode.Rect] = 'bezierrect';

class WallPool {
	/**@readonly @type {Wall[]}*/ static walls = [];
	/**
	 * @param {WallData} wallData
	 * @returns {Wall}
	 */
	static acquire(wallData) {
		const WallDocumentClass = getWallDocumentClass();
		return new Wall(new WallDocumentClass(wallData, { parent: canvas.scene }));
	}
}

export class CurvyWallToolManager {
	/** @readonly */
	static PREF_DROP_KEY = 'drop-key';
	/**@type {CurvyWallToolManager}*/ static #_instance;
	#_mode = Mode.None;
	/**@type {WallsLayer}*/ get #wallsLayer() { return canvas.walls; }
	/**@type {Wall[]}*/ #walls = [];
	/**@type {InputHandler|null}*/ #currentHandler = null;
	/**@type {import("./tools/BezierTool.mjs").BezierTool|null}*/ #_activeTool = null;
	/**@type { (mode: Mode, toolMode: ToolMode | null) => void }*/
	#_modeListener = null;
	#_ignoreNextToolModeChange = false;
	/**@type {Map<Mode, object>}*/ #_previousToolData = new Map([
		[Mode.Cube, { l1: [-100, 0], l2: [100, 0], c1: [-100, -132], c2: [100, -132] }],
		[Mode.Quad, { l1: [-100, 0], l2: [100, 0], c: [0, -132] }],
		[Mode.Circ, { l1: [-100, -100], l2: [100, 100], a1: 0, a2: 0 }],
		[Mode.Rect, { l1: [-100, -100], l2: [100, 100], t: 1, r: 1, b: 1, l: 1 }],
	]);
	#_pointMapper = new PointMapper();

	get pointMapper() { return this.#_pointMapper; }

	get segments() { return this.#_activeTool.segments; }
	set segments(value) {
		this.#_activeTool.segments = Math.clamp(value, 1, 64);
		if (this.mode != Mode.None)
			this.render();
	}
	get activeTool() { return this.#_activeTool; }

	#_inPointMapMode = false;
	/**@type {boolean}*/
	get currentlyMappingPoints() { return this._inPointMapMode; }

	/**@private*/constructor() { }
	static get instance() {
		return this.#_instance || (this.#_instance = new this());
	}

	/**@type {Mode}*/
	get mode() { return this.#_mode; }
	set mode(value) {
		if (this.#_mode === value) return;
		this.#_ignoreNextToolModeChange = this.activeTool?.mode !== ToolMode.NotPlaced;
		this.clearTool();
		if (this._inPointMapMode)
			this.togglePointMapping();
		this.#_mode = value;
		if (this._inPointMapMode)
			this.#_pointMapper.points = [];
		switch (value) {
			case Mode.None:
				this.#_activeTool = null;
				break;
			case Mode.Cube:
				this.#_activeTool = new CubicTool();
				break;
			case Mode.Quad:
				this.#_activeTool = new QuadTool();
				break;
			case Mode.Circ:
				this.#_activeTool = new CircleTool();
				break;
			case Mode.Rect:
				this.#_activeTool = new RectangleTool();
				break;
		}
		this.#_activeTool?.setModeListener((/**@type {ToolMode}*/toolMode) => {
			if (this.#_ignoreNextToolModeChange) {
				this.#_ignoreNextToolModeChange = false;
				return;
			}
			if (this.#_modeListener !== null)
				this.#_modeListener(this.#_mode, toolMode);
		});
		if (this.#_modeListener !== null)
			this.#_modeListener(value, this.activeTool?.mode);
	}
	/**
	 * @param {(mode: Mode, toolMode: ToolMode | null) => void} listener
	 */
	setModeListener(listener) {
		this.#_modeListener = listener;
	}

	async apply() {
		if (!this.activeTool || this.activeTool.mode != ToolMode.Placed) return;
		const data = this.#_getCurrentWallData();
		if (data.length === 0) return;
		await canvas.scene.createEmbeddedDocuments("Wall", data);
		this.clearTool();
	}

	clearTool() {
		if (!this.#_activeTool) {
			this.#_ignoreNextToolModeChange = false;
			return;
		}
		this.#_activeTool.clearTool();
		this.#walls = [];
		this.#wallsLayer?.preview?.removeChildren();
		this.render();
	}

	#notification = null;
	togglePointMapping() {
		this._inPointMapMode = !this._inPointMapMode;
		if (this._inPointMapMode) {
			this.#_pointMapper.points = [];
			this.#notification = ui.notifications.info(game.i18n.localize(this.#_pointMapper.getTooltipMessage()), { permanent: true });
		} else if (this.#notification?.active) {
			ui.notifications.remove(this.#notification);
			this.#notification = null;
		}
		this.render();
	}
	/**@type {boolean}*/
	get canApplyPointMapping() {
		return this.#_pointMapper.hasEnoughData();
	}
	applyPointMapping() {
		if (!this._inPointMapMode) return;
		this._inPointMapMode = false;
		this.#_pointMapper.bindData(this.#_activeTool);
		this.#_activeTool.setMode(ToolMode.Placed);
		ui.notifications.remove(this.#notification);
		this.render();
	}

	/**
	 * @param {Function} wrapped
	 * @param {PIXI.InteractionEvent} event
	 * @returns {void}
	 */
	static _onClickLeft(wrapped, event) {
		const self = CurvyWallToolManager.instance;
		if (self._inPointMapMode) {
			if (!self.#_pointMapper.checkPointForClick(event.interactionData.origin, event))
				return;
			if (self.#_pointMapper.hasEnoughData())
				self.#_modeListener(self.mode, ToolMode.NotPlaced);
			self.render();
			return;
		}

		if (self.mode == Mode.None || self.activeTool == null) return wrapped(event);
		if (self.activeTool.checkPointForClick(event.interactionData.origin, event)) {
			self.render();
			return;
		}
		if ((event.originalEvent ?? event.data?.originalEvent).ctrlKey) {
			self.activeTool.startedWithCtrlHeld = true;
		}
		if (SETTINGS.get(CurvyWallToolManager.PREF_DROP_KEY) === 'ctrl' && !(event.originalEvent ?? event.data?.originalEvent).ctrlKey) return;
		if (SETTINGS.get(CurvyWallToolManager.PREF_DROP_KEY) === 'alt' && !(event.originalEvent ?? event.data?.originalEvent).altKey) return;
		self.activeTool.placeTool(event.interactionData.origin, self.#_previousToolData.get(self.#_mode));
		self.render();
	}
	/**
	 * @param {Function} wrapped
	 * @param {PIXI.InteractionEvent} event
	 * @returns {void}
	 */
	static _onDragLeftStart(wrapped, event) {
		const self = CurvyWallToolManager.instance;
		if (self._inPointMapMode) {
			self.#currentHandler = self.#_pointMapper.checkPointForDrag(event.interactionData.origin);
			if (self.#currentHandler == null) return;
			self.#currentHandler.start(event.interactionData.origin, event.interactionData.destination, event);
			self.render();
			return;
		}
		if (self.mode == Mode.None || self.activeTool == null) return wrapped(event);
		self.#currentHandler = self.activeTool.checkPointForDrag(event.interactionData.origin);
		if (self.#currentHandler == null) return;
		self.#currentHandler.start(event.interactionData.origin, event.interactionData.destination, event);
		self.render();
	}
	/**
	 * @param {Function} wrapped
	 * @param {PIXI.InteractionEvent} event
	 * @returns {void}
	 */
	static _onDragLeftMove(wrapped, event) {
		const self = CurvyWallToolManager.instance;
		if (self.mode == Mode.None || !self.#currentHandler) return wrapped(event);
		if (self.activeTool.startedWithCtrlHeld && !(event.originalEvent ?? event.data?.originalEvent).ctrlKey) {
			self.activeTool.startedWithCtrlHeld = false;
		}
		self.#currentHandler.move(event.interactionData.origin, event.interactionData.destination, event);
		self.render();
	}
	/**
	 * @param {Function} wrapped
	 * @param {PIXI.InteractionEvent} event
	 * @returns {void}
	 */
	static _onDragLeftDrop(wrapped, event) {
		const self = CurvyWallToolManager.instance;
		if (self.mode == Mode.None || !self.#currentHandler) return wrapped(event);
		self.activeTool.startedWithCtrlHeld = false;
		self.#currentHandler.stop(event.interactionData.origin, event.interactionData.destination, event);
		self.#currentHandler = null;
		self.render();
	}
	/**
	 * @param {Function} wrapped
	 * @param {PIXI.InteractionEvent} event
	 * @returns {void}
	 */
	static _onDragLeftCancel(wrapped, event) {
		const self = CurvyWallToolManager.instance;
		if (self.mode == Mode.None) return wrapped(event);
		else if (!self.#currentHandler) return;
		self.#currentHandler.cancel();
		self.#currentHandler = null;
		self.render();
	}
	/**
	 * @param {Function} wrapped
	 * @param {PIXI.InteractionEvent} event
	 * @returns {void}
	 */
	static _onClickRight(wrapped, event) {
		const self = CurvyWallToolManager.instance;
		if (!(event.originalEvent ?? event.data?.originalEvent).ctrlKey || self.mode == Mode.None) return wrapped(event);
		self.mode = Mode.None;
		self.render();
	}

	/**@type {object|null}*/ static #wallDefaults = null;
	/**
	 * Default values for every Wall field, so that switching wall types fully resets the preview.
	 * @returns {object}
	 */
	static get wallDefaults() {
		if (!this.#wallDefaults) {
			const WallDocumentClass = getWallDocumentClass();
			const defaults = new WallDocumentClass({ c: [0, 0, 1, 1] }).toObject();
			delete defaults._id;
			delete defaults.c;
			delete defaults._stats;
			this.#wallDefaults = defaults;
		}
		return foundry.utils.deepClone(this.#wallDefaults);
	}

	/**
	 * Update an unsaved preview wall's document with new data.
	 * @param {Wall} wall
	 * @param {object} source
	 */
	static setWallData(wall, source) {
		const data = foundry.utils.mergeObject(CurvyWallToolManager.wallDefaults, source, { inplace: false });
		wall.document.updateSource(data);
	}

	/**
	 * @param {Wall} wall
	 */
	static #refreshWall(wall) {
		if (typeof wall.refresh === 'function') wall.refresh();
		else wall.renderFlags?.set({ refresh: true });
	}

	#graphicsContext = new PIXI.Graphics(null);
	render() {
		if (!this.#wallsLayer?.preview) return;
		this.#wallsLayer.preview.removeChildren();
		if (this.currentlyMappingPoints) {
			this.#_pointMapper.clearContext(this.#graphicsContext);
			this.#graphicsContext.clear();
			this.#graphicsContext.removeChildren();
			this.#wallsLayer.preview.addChild(this.#graphicsContext);
			this.#_pointMapper.drawHandles(this.#graphicsContext);
			return;
		}

		if (this.activeTool == null) return;
		const pointData = this.activeTool?.getSegments(this.segments);
		if (pointData.length == 0) return;
		/**@type {WallData}*/const wallData = getWallDataFromActiveTool();

		while (this.#walls.length > pointData.length - 1) {
			const wall = this.#walls.pop();
			this.#wallsLayer.preview.removeChild(wall);
		}
		if (pointData[0].x !== undefined) {
			/**@type {PIXI.Point[]}*/const points = pointData;
			for (let c = 0; c < points.length - 1; c++) {
				/**@type {WallData}*/const data = foundry.utils.mergeObject(CurvyWallToolManager.wallDefaults, wallData, { inplace: false });
				delete data._id;
				data.c = [points[c].x, points[c].y, points[c + 1].x, points[c + 1].y];
				if (c == this.#walls.length) {
					this.#walls.push(WallPool.acquire(data));
					this.#wallsLayer.preview.addChild(this.#walls[c]);
					this.#walls[c].draw();
				} else {
					CurvyWallToolManager.setWallData(this.#walls[c], data);
					this.#wallsLayer.preview.addChild(this.#walls[c]);
					CurvyWallToolManager.#refreshWall(this.#walls[c]);
				}
			}
		}
		else if (pointData[0][0].x !== undefined) {
			/**@type {PIXI.Point[][]}*/const points = pointData;
			if (this.#walls.length > points.length) {
				const wall = this.#walls.pop();
				this.#wallsLayer.preview.removeChild(wall);
			}
			for (let c = 0; c < points.length; c++) {
				/**@type {WallData}*/const data = foundry.utils.mergeObject(CurvyWallToolManager.wallDefaults, wallData, { inplace: false });
				delete data._id;
				data.c = [points[c][0].x, points[c][0].y, points[c][1].x, points[c][1].y];
				if (c == this.#walls.length) {
					this.#walls.push(WallPool.acquire(data));
					this.#wallsLayer.preview.addChild(this.#walls[c]);
					this.#walls[c].draw();
				} else {
					CurvyWallToolManager.setWallData(this.#walls[c], data);
					this.#wallsLayer.preview.addChild(this.#walls[c]);
					CurvyWallToolManager.#refreshWall(this.#walls[c]);
				}
			}
		}

		this.activeTool.clearContext(this.#graphicsContext);
		this.#graphicsContext.removeChildren().forEach(x => x.destroy());
		this.#graphicsContext.clear();
		this.#graphicsContext.visible = true;
		this.#wallsLayer.preview.addChild(this.#graphicsContext);
		this.activeTool.drawHandles(this.#graphicsContext);
		this.#_previousToolData.set(this.#_mode, this.activeTool.getData());
	}

	init() {
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.placeables.Wall.prototype._onDragLeftStart', (/**@type {any}*/wrapped,/**@type {any[]}*/...args) => {
			this.clearTool();
			wrapped(...args);
		}, 'WRAPPER');
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.layers.WallsLayer.prototype.clearPreviewContainer', (/**@type {Function}*/wrapped) => {
			this.clearTool();
			return wrapped();
		}, 'WRAPPER');
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.applications.ui.SceneControls.prototype.activate', async (/**@type {any}*/wrapped,/**@type {any[]}*/...args) => {
			const result = await wrapped(...args);
			this.render();
			return result;
		}, 'WRAPPER');
	}

	patchWallsLayer() {
		// V14: The layer may refuse to start a drag when no creation tool is active (e.g. a palette
		// preset was just clicked). Always allow drags while one of our tools is active.
		if (typeof foundry.canvas.layers.WallsLayer.prototype._canDragLeftStart === 'function') {
			libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.layers.WallsLayer.prototype._canDragLeftStart', function (/**@type {Function}*/wrapped, ...args) {
				const self = CurvyWallToolManager.instance;
				if (self._inPointMapMode || (self.mode != Mode.None && self.activeTool != null)) return true;
				return wrapped(...args);
			}, 'MIXED');
		}
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.layers.WallsLayer.prototype._onClickLeft', CurvyWallToolManager._onClickLeft, 'MIXED');
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.layers.WallsLayer.prototype._onDragLeftStart', CurvyWallToolManager._onDragLeftStart, 'MIXED');
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.layers.WallsLayer.prototype._onDragLeftMove', CurvyWallToolManager._onDragLeftMove, 'MIXED');
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.layers.WallsLayer.prototype._onDragLeftDrop', CurvyWallToolManager._onDragLeftDrop, 'MIXED');
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.layers.WallsLayer.prototype._onDragLeftCancel', CurvyWallToolManager._onDragLeftCancel, 'MIXED');
		libWrapper.register(SETTINGS.MOD_NAME, 'foundry.canvas.layers.WallsLayer.prototype._onClickRight', CurvyWallToolManager._onClickRight, 'MIXED');
		Hooks.on('requestCurvyWallsRedraw', () => this.render());
	}

	/**
	 * @returns {Record<string, unknown>[]}
	 */
	#_getCurrentWallData() {
		// Copy every field (including V14 Scene Levels, window thresholds, door animations, etc.)
		return this.#walls
			.map(x => {
				const data = x.document.toObject();
				delete data._id;
				delete data._stats;
				return data;
			});
	}
}
/*
	c: [x0: number, y0: number, x1: number, y1: number];
	light: foundry.CONST.WALL_SENSE_TYPES;
	move: foundry.CONST.WALL_MOVEMENT_TYPES;
	sight: foundry.CONST.WALL_SENSE_TYPES;
	sound: foundry.CONST.WALL_SENSE_TYPES;
	dir: foundry.CONST.WALL_DIRECTIONS;
	door: foundry.CONST.WALL_DOOR_TYPES;
	ds: foundry.CONST.WALL_DOOR_STATES;
	flags: ConfiguredFlags<'Wall'>;
*/