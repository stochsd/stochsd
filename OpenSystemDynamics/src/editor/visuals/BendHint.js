// @ts-check
/**
 * Shows, while the start or end of a flow is dragged, what right clicking does: a mouse with its left button held and its
 * right button clicking, and a + or − beside it, up and to the left of the cursor. That spot is free of the flow, whose last segment runs straight
 * through the cursor, and of the cursor's arrow, which points down to the right. If a new bend would take the flow off
 * the line it is held on, the segment it would make is shown faintly, from that end to the cursor.
 */
class BendHint {
	/** @type {SVGGElement | null} */
	static #group = null;
	/** Where the mouse icon and the sign are, from the cursor */
	static #mouseOffset = /** @type {Point} */ ([-36, -32]);
	static #signOffset = /** @type {Point} */ ([-14, -23]);
	/** How far the cursor must be off the line before the new segment is shown, so it does not flicker */
	static #previewMinLength = 10;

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
		/** @type {Element[]} */
		const elements = [];
		const isStart = handle === flow.startHandle;
		const preview = action === "add" ? BendHint.#previewSegment(flow, isStart, cursor) : null;
		if (preview) {
			elements.push(BendHint.#faintSegment(preview, flow.color, !isStart));
		}
		elements.push(BendHint.#mouseIcon(x + BendHint.#mouseOffset[0], y + BendHint.#mouseOffset[1]));
		elements.push(BendHint.#sign(x + BendHint.#signOffset[0], y + BendHint.#signOffset[1], action === "add" ? "+" : "−"));
		BendHint.#group = SVG.append(SVG.handleLayer, SVG.group(elements, undefined, "bend-hint"));
		BendHint.#group.setAttribute("pointer-events", "none");
	}

	static hide() {
		BendHint.#group?.remove();
		BendHint.#group = null;
	}

	/**
	 * The segment a bend added at the dragged end would make, if that end is held on its line away from the cursor:
	 * straight from the end, across the segment next to it, to the cursor's level.
	 * @param {FlowVisual} flow
	 * @param {boolean} isStart - the start is dragged, else the end
	 * @param {Point} cursor
	 * @returns {[Point, Point] | null} in the direction of the flow
	 */
	static #previewSegment(flow, isStart, cursor) {
		const points = flow.path.points;
		const end = isStart ? points[0] : points[points.length - 1];
		const isHorizontal = flow.path.segmentAxis(isStart ? 0 : points.length - 2) === "horizontal";
		/** @type {Point} */
		const corner = isHorizontal ? [end[0], cursor[1]] : [cursor[0], end[1]];
		const length = Math.abs(corner[0] - end[0]) + Math.abs(corner[1] - end[1]);
		if (length < BendHint.#previewMinLength) {
			return null;
		}
		return isStart ? [corner, [end[0], end[1]]] : [[end[0], end[1]], corner];
	}

	/**
	 * A faint flow segment with the handle of its dragged end, drawn the way FlowVisual draws a flow.
	 * @param {[Point, Point]} segment - in the direction of the flow
	 * @param {string} color
	 * @param {boolean} isAtEnd - the segment ends the flow, so it has the arrow head and the handle at its end,
	 * else the handle is at its start
	 * @returns {SVGGElement}
	 */
	static #faintSegment([from, to], color, isAtEnd) {
		const direction = /** @type {Point} */ ([from[0] - to[0], from[1] - to[1]]);
		const length = Math.hypot(...direction);
		/** @type {(amount: number) => Point} */
		const shortened = amount => isAtEnd ? [to[0] + direction[0] / length * amount, to[1] + direction[1] / length * amount] : to;
		const outerPath = SVG.widePath(5, color);
		outerPath.setPoints([from, shortened(12)]);
		outerPath.update();
		const innerPath = SVG.widePath(3, "white");
		innerPath.setPoints([from, shortened(8)]);
		innerPath.update();
		/** @type {Element[]} */
		const elements = [outerPath, innerPath];
		if (isAtEnd) {
			const arrowHead = SVG.arrowHead(color, "white");
			arrowHead.setPosition(to, direction);
			arrowHead.update();
			elements.push(arrowHead);
		}
		const [handleX, handleY] = isAtEnd ? to : from;
		elements.push(SVG.circle(handleX, handleY, 5, color, "white"));
		const group = SVG.group(elements, undefined, "bend-hint-preview");
		group.setAttribute("opacity", "0.3");
		return group;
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
