// @ts-check
/**
 * Shows, while the start or end of a flow is dragged, what right clicking lets the user do: a mouse with its left button
 * held and its right button clicking, and an arrow for where the end can then be moved. The arrow is drawn like a piece of
 * the flow. It splits to both sides when a bend is added, and goes straight on when the bend next to the end is removed.
 * The hint is where the cloud of the end is when it is not dragged, straight out from the flow.
 */
class BendHint {
	/** @type {SVGGElement | null} */
	static #group = null;
	/** How far out from the end the middle of the mouse icon is, past the cursor, which points down to the right */
	static #mouseDistance = { right: 25, left: 17, down: 34, up: 20 };
	/** Arrows drawn for going right, around their middle, and open at the back where the flow comes from */
	static #arrowPaths = {
		add: "M-9,-2.6 H-2.6 V-14 H-6.5 L0,-23 L6.5,-14 H2.6 V14 H6.5 L0,23 L-6.5,14 H-2.6 V2.6 H-9",
		remove: "M-16,-2.6 H7 V-6.5 L16,0 L7,6.5 V2.6 H-16",
	};

	/**
	 * @param {FlowVisual} flow
	 * @param {Handle} handle - the start or end handle being dragged
	 * @param {Point} cursor
	 */
	static show(flow, handle, cursor) {
		BendHint.hide();
		const action = flow.bendAction(handle, cursor);
		// Over a stock there is no hint, which shows that the end attaches there when dropped
		if (!action || flow.isDraggedOverStock(handle)) {
			return;
		}
		const points = handle === flow.startHandle ? [...flow.path.points].reverse() : flow.path.points;
		const end = points[points.length - 1];
		const out = BendHint.#direction(points[points.length - 2], end);
		const isHorizontal = out === "right" || out === "left";
		const mouseDistance = BendHint.#mouseDistance[out];
		// The arrow that goes straight on lies across the way out, so it is closer to the mouse than the one that splits
		const arrowDistance = mouseDistance + (isHorizontal ? 18 : 21) + (action === "add" ? 4 : 0);
		const arrowDirection = action === "add" ? out : BendHint.#direction(points[points.length - 3], points[points.length - 2]);
		BendHint.#group = SVG.append(SVG.handleLayer, SVG.group([
			BendHint.#mouseIcon(BendHint.#outFrom(end, out, mouseDistance)),
			BendHint.#arrow(action, BendHint.#outFrom(end, out, arrowDistance), arrowDirection, flow.color),
		], undefined, "bend-hint"));
		BendHint.#group.setAttribute("pointer-events", "none");
	}

	static hide() {
		BendHint.#group?.remove();
		BendHint.#group = null;
	}

	/**
	 * @param {Point} from
	 * @param {Point} to
	 * @returns {"right" | "left" | "down" | "up"}
	 */
	static #direction([fromX, fromY], [toX, toY]) {
		const [dx, dy] = [toX - fromX, toY - fromY];
		if (Math.abs(dx) >= Math.abs(dy)) {
			return dx >= 0 ? "right" : "left";
		}
		return dy >= 0 ? "down" : "up";
	}

	/**
	 * @param {Point} point
	 * @param {"right" | "left" | "down" | "up"} direction
	 * @param {number} distance
	 * @returns {Point}
	 */
	static #outFrom([x, y], direction, distance) {
		switch (direction) {
			case "right": return [x + distance, y];
			case "left": return [x - distance, y];
			case "down": return [x, y + distance];
			case "up": return [x, y - distance];
		}
	}

	/**
	 * A mouse with its left button held down and its right button clicking, with its middle at (x, y).
	 * @param {Point} center
	 * @returns {SVGGElement}
	 */
	static #mouseIcon([x, y]) {
		const body = SVG.path("M1,8 A7,7 0 0 1 15,8 V15 A7,7 0 0 1 1,15 Z", "black", "white", "", { "stroke-width": "1.3" });
		const leftButton = SVG.path("M8,1 A7,7 0 0 0 1,8 H8 Z", "none", "black", "");
		const divider = SVG.path("M8,1 V8 M1,8 H15", "black", "none", "", { "stroke-width": "1.3" });
		const rightButton = SVG.path("M8,1 A7,7 0 0 1 15,8 H8 Z", "none", "black", "");
		// Keeps the two filled buttons apart
		const gap = SVG.path("M8,1.7 V7.4", "white", "none", "", { "stroke-width": "1.4" });
		const rightClick = SVG.group([rightButton, gap, BendHint.#clicking()], undefined, "bend-hint-right-click");
		return SVG.group([body, leftButton, divider, rightClick], `translate(${x},${y}) scale(0.95) translate(-8,-11.5)`);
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
	 * @param {"add" | "remove"} action
	 * @param {Point} center
	 * @param {"right" | "left" | "down" | "up"} direction - the way it goes on from its open end
	 * @param {string} color
	 * @returns {SVGGElement}
	 */
	static #arrow(action, [x, y], direction, color) {
		const angle = { right: 0, down: 90, left: 180, up: 270 }[direction];
		const path = SVG.path(BendHint.#arrowPaths[action], color, "white", "", { "stroke-width": "1.3", "stroke-linejoin": "round" });
		const arrow = SVG.group([path], `translate(${x},${y}) rotate(${angle})`, "bend-hint-arrow");
		arrow.setAttribute("data-action", action);
		arrow.setAttribute("data-direction", direction);
		return arrow;
	}
}
