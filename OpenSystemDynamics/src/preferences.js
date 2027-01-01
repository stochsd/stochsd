/** @typedef {"TimeUnit" | "DefinitionEditor" | "ConverterEditor" | "Simulation" | "Flow"} PreferenceCategory */

/** @typedef {string | { on: string, off: string }} PreferenceImage - One image, or one image per checkbox state */

/**
 * @typedef {Object} PreferenceInfo
 * @property {PreferenceCategory} category - The group the preference is shown under in the PreferencesDialog.
 * @property {boolean} default - The value used until the user changes it.
 * @property {"boolean"} type - Decides how the preference is edited.
 * @property {string} title
 * @property {string} description
 * @property {PreferenceImage} [image]
 * @property {boolean} [needsRestart] - Changing it restarts StochSD, keeping the model, for it to take effect.
 */

/** @typedef {keyof typeof Preferences.template} PreferenceKey */
/** @typedef {Record<PreferenceKey, boolean>} StoredPreferences - What is stored as JSON in localStorage under "preferences" */

class Preferences {
	/** @satisfies {Record<string, PreferenceInfo>} */
	static template = {
		"promptTimeUnitDialogOnStart": {
			category: "TimeUnit",
			default: true,
			type: "boolean",
			title: "Show Time Unit Dialog at Startup",
			description: "Controls whether the Time Unit dialog is shown at startup."
		},
		"forceTimeUnit": {
			category: "TimeUnit",
			default: true,
			type: "boolean",
			title: "Require Time Unit",
			description: "Controls whether a time unit must be set before the model can be edited."
		},
		"showFunctionHelper": {
			category: "DefinitionEditor",
			default: false,
			type: "boolean",
			title: "Show Function Helper",
			description: "Show help in Definition Editor depending on cursor position. (Experimental feature)",
			image: "./graphics/showArgumentHelper.png",
		},
		"showConverterPlotPreview": {
			category: "ConverterEditor",
			default: true,
			type: "boolean",
			title: "Show Converter Plot Preview",
			description: "Show a plot of the converter's values while editing them.",
			image: {
				on: "./graphics/showConverterPlotPreviewOn.png",
				off: "./graphics/showConverterPlotPreviewOff.png"
			}
		},
		"limitSimulationSteps": {
			category: "Simulation",
			default: true,
			type: "boolean",
			title: "Limit Simulation Steps",
			description: "Prevent simulations of more than 10<sup>5</sup> time steps, which may be slow."
		},
		"showFlowHint": {
			category: "Flow",
			default: true,
			type: "boolean",
			title: "Show Flow Hint (Manual Bending Only)",
			description: "While dragging the start or end of a flow, show that right clicking lets it move sideways. Only for flows bent by hand, not when flows are routed automatically.",
			image: {
				on: "./graphics/showFlowHintOn.gif",
				off: "./graphics/showFlowHintOff.gif"
			}
		},
		"autoRouteFlows": {
			category: "Flow",
			default: false,
			type: "boolean",
			needsRestart: true,
			title: "Route Flows Automatically (Experimental)",
			description: "Flows find their own way between stocks, instead of being bent by right clicking while dragging their end. StochSD restarts, keeping the model, when this is changed."
		}
		// primitiveFontSize
		// showArgumentHelper
		// theme (classic/modern)
	}
	static setup() {
		const preferences = Preferences.getAll()
		Object.entries(Preferences.template).forEach(([key, info]) => {
			if (preferences[key] == undefined)
				preferences[key] = info.default
		})
		Preferences.store(preferences)
	}
	/**
	 * @param {PreferenceKey} key
	 * @returns {boolean}
	 */
	static get(key) {
		return Preferences.getAll()[key]
	}
	/** @returns {StoredPreferences} */
	static getAll() {
		const prefsString = localStorage.getItem("preferences")
		return prefsString ? JSON.parse(prefsString) : /** @type {StoredPreferences} */ ({})
	}
	/** 
	 * @param {PreferenceKey} key
	 * @param {boolean} value
	 */
	static set(key, value) {
		const prefs = Preferences.getAll()
		prefs[key] = value
		Preferences.store(prefs)
	}
	/** @param {StoredPreferences} object */
	static store(object) {
		localStorage.setItem("preferences", JSON.stringify(object))
	}
	/** @returns {PreferenceCategory[]} */
	static getCategories() {
		return [...new Set(Object.values(Preferences.template).map(info => info.category))]
	}
	/**
	 * @param {PreferenceCategory} category
	 * @returns {PreferenceKey[]}
	 */
	static getKeysInCategory(category) {
		return Preferences.getKeys().filter(key => Preferences.getInfo(key).category == category)
	}
	/** @returns {PreferenceKey[]} */
	static getKeys() {
		return /** @type {PreferenceKey[]} */ (Object.keys(Preferences.template))
	}
	/**
	 * @param {PreferenceKey} key
	 * @returns {PreferenceInfo}
	 */
	static getInfo(key) {
		return Preferences.template[key]
	}
}