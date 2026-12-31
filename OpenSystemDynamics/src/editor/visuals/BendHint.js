// @ts-check
/**
 * Shows, while the start or end of a flow is dragged, what right clicking does: a mouse with its left button held and its
 * right button clicking, and a + or − beside it, up and to the left of the cursor. That spot is free of the flow, whose
 * last segment runs straight through the cursor, and of the cursor's arrow, which points down to the right.
 */
class BendHint {
	/** @type {SVGGElement | null} */
	static #group = null;
	/** Where the mouse icon and the sign are, from the cursor */
	static #mouseOffset = /** @type {Point} */ ([-36, -32]);
	static #signOffset = /** @type {Point} */ ([-14, -23]);

	/**
	 * @param {FlowVisual} flow
	 * @param {Handle} handle - the start or end handle being dragged
	 * @param {Point} cursor
	 */
	static show(flow, handle, cursor) {
		BendHint.hide();
		const action = flow.bendAction(handle, cursor);
		if (!action) {
			return;
		}
		const [x, y] = cursor;
		const elements = [
			BendHint.#mouseIcon(x + BendHint.#mouseOffset[0], y + BendHint.#mouseOffset[1]),
			BendHint.#sign(x + BendHint.#signOffset[0], y + BendHint.#signOffset[1], action === "add" ? "+" : "−"),
		];
		BendHint.#group = SVG.append(SVG.handleLayer, SVG.group(elements, undefined, "bend-hint"));
		BendHint.#group.setAttribute("pointer-events", "none");
	}

	static hide() {
		BendHint.#group?.remove();
		BendHint.#group = null;
	}

	/**
	 * A mouse with its left button held down and its right button clicking, with its top left corner at (x, y).
	 * @param {number} x
	 * @param {number} y
	 * @returns {SVGGElement}
	 */
	static #mouseIcon(x, y) {
		const body = SVG.path("M1,8 A7,7 0 0 1 15,8 V15 A7,7 0 0 1 1,15 Z", "black", "white", "", { "stroke-width": "1.3" });
		const leftButton = SVG.path("M8,1 A7,7 0 0 0 1,8 H8 Z", "none", "black", "");
		const divider = SVG.path("M8,1 V8 M1,8 H15", "black", "none", "", { "stroke-width": "1.3" });
		const rightButton = SVG.path("M8,1 A7,7 0 0 1 15,8 H8 Z", "none", "black", "");
		// Keeps the two filled buttons apart
		const gap = SVG.path("M8,1.7 V7.4", "white", "none", "", { "stroke-width": "1.4" });
		const rightClick = SVG.group([rightButton, gap, BendHint.#clicking()], undefined, "bend-hint-right-click");
		return SVG.group([body, leftButton, divider, rightClick], `translate(${x},${y}) scale(0.8)`);
	}

	/**
	 * Shows the element it is put in for the last 0.3 s of every second. It is timed from when the page loaded, not from
	 * when it is added, so it runs on evenly though the hint is drawn anew on every mouse move.
	 * @returns {SVGElement}
	 */
	static #clicking() {
		const animate = document.createElementNS("http://www.w3.org/2000/svg", "animate");
		const attributes = {
			attributeName: "visibility", values: "hidden;visible", keyTimes: "0;0.7",
			calcMode: "discrete", dur: "1s", repeatCount: "indefinite",
		};
		for (const [name, value] of Object.entries(attributes)) {
			animate.setAttribute(name, value);
		}
		return animate;
	}

	/**
	 * A + or − in a circle, centered on (x, y).
	 * @param {number} x
	 * @param {number} y
	 * @param {"+" | "−"} sign
	 * @returns {SVGGElement}
	 */
	static #sign(x, y, sign) {
		const circle = SVG.circle(x, y, 6, "black", "white", null, { "stroke-width": "1.5" });
		const bars = sign === "+" ? `M${x - 3.5},${y} H${x + 3.5} M${x},${y - 3.5} V${y + 3.5}` : `M${x - 3.5},${y} H${x + 3.5}`;
		const lines = SVG.path(bars, "black", "none", "", { "stroke-width": "1.8" });
		const group = SVG.group([circle, lines], undefined, "bend-hint-sign");
		group.setAttribute("data-sign", sign);
		return group;
	}
}
