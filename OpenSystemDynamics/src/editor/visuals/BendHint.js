// @ts-check
/**
 * Shows, while the end of a flow is dragged, what right clicking does: a mouse with its right button filled and a
 * + or − beside it, up and to the left of the cursor. That spot is free of the flow, whose last segment runs straight
 * through the cursor, and of the cursor's arrow, which points down to the right. If a new bend would take the flow off
 * the line it is held on, the segment it would start is shown faintly, from the end to the cursor.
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
	 * @param {FlowVisual} flow - whose end is dragged
	 * @param {Point} cursor
	 */
	static show(flow, cursor) {
		BendHint.hide();
		const action = flow.bendAction(cursor);
		if (!action) {
			return;
		}
		const [x, y] = cursor;
		/** @type {Element[]} */
		const elements = [];
		const preview = action === "add" ? BendHint.#previewSegment(flow, cursor) : null;
		if (preview) {
			elements.push(BendHint.#faintSegment(preview, flow.color));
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
	 * The segment a bend added at the end would start, if the end is held on its line away from the cursor:
	 * straight from the end, across its last segment, to the cursor's level.
	 * @param {FlowVisual} flow
	 * @param {Point} cursor
	 * @returns {[Point, Point] | null}
	 */
	static #previewSegment(flow, cursor) {
		const points = flow.path.points;
		const end = points[points.length - 1];
		const isLastHorizontal = flow.path.segmentAxis(points.length - 2) === "horizontal";
		/** @type {Point} */
		const corner = isLastHorizontal ? [end[0], cursor[1]] : [cursor[0], end[1]];
		const length = Math.abs(corner[0] - end[0]) + Math.abs(corner[1] - end[1]);
		return length >= BendHint.#previewMinLength ? [[end[0], end[1]], corner] : null;
	}

	/**
	 * A faint flow segment with its arrow head and end handle, drawn the way FlowVisual draws a flow.
	 * @param {[Point, Point]} segment
	 * @param {string} color
	 * @returns {SVGGElement}
	 */
	static #faintSegment([from, to], color) {
		const direction = /** @type {Point} */ ([from[0] - to[0], from[1] - to[1]]);
		const length = Math.hypot(...direction);
		/** @type {(amount: number) => Point} */
		const shortened = amount => [to[0] + direction[0] / length * amount, to[1] + direction[1] / length * amount];
		const outerPath = SVG.widePath(5, color);
		outerPath.setPoints([from, shortened(12)]);
		outerPath.update();
		const innerPath = SVG.widePath(3, "white");
		innerPath.setPoints([from, shortened(8)]);
		innerPath.update();
		const arrowHead = SVG.arrowHead(color, "white");
		arrowHead.setPosition(to, direction);
		arrowHead.update();
		const endHandle = SVG.circle(to[0], to[1], 5, color, "white");
		const group = SVG.group([outerPath, innerPath, arrowHead, endHandle], undefined, "bend-hint-preview");
		group.setAttribute("opacity", "0.3");
		return group;
	}

	/**
	 * A mouse with its right button filled, with its top left corner at (x, y).
	 * @param {number} x
	 * @param {number} y
	 * @returns {SVGGElement}
	 */
	static #mouseIcon(x, y) {
		const body = SVG.path("M1,8 A7,7 0 0 1 15,8 V15 A7,7 0 0 1 1,15 Z", "black", "white", "", { "stroke-width": "1.3" });
		const rightButton = SVG.path("M8,1 A7,7 0 0 1 15,8 H8 Z", "none", "black", "");
		const divider = SVG.path("M8,1 V8 M1,8 H15", "black", "none", "", { "stroke-width": "1.3" });
		return SVG.group([body, rightButton, divider], `translate(${x},${y}) scale(0.8)`);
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
