/**
 * A flow that finds its own route between stocks, when that is turned on in the preferences. It leaves and enters
 * stocks through the sides the mouse goes through, keeps clear of them, and keeps where the user puts its middle
 * segments, which are moved by dragging the corners.
 */
class AutoFlowVisual extends FlowVisual {
	/**
	 * Where the user put the middle segments of routes of the given shape, by segment index. Kept while the route
	 * has another shape, for when it gets that shape back.
	 * @type {{ shape: string, segments: (SegmentAdjustment | null)[] }}
	 */
	#adjustments = { shape: "", segments: [] };
	/** @type {StockVisual | null} - the stock the dragged end is routed into, to attach to when dropped */
	#routedInto = null;
	/** @type {Side | null} - the side of the other end's stock the mouse left through while dragging an end */
	#leftThrough = null;
	/** @type {Point | null} - where the mouse last was inside the other end's stock while dragging an end */
	#lastInside = null;
	/**
	 * Where the user put each end on its stock, from the stock's center, so routes leave and enter there when they go
	 * through that side. Null for the middle of the side. Kept when a straight flow slides an end to stay straight.
	 * @type {{ start: Point | null, end: Point | null }}
	 */
	#endOffsets = { start: null, end: null };
	static #routeMargin = 30;
	/** How close to the middle of a side the mouse may be, for the flow to enter there */
	static #middleSnap = 4;

	/**
	 * Moves a corner to position by sliding the segments on each side of it sideways. A middle segment goes as far
	 * as it can keeping the route's shape and its distance to the stocks, and where it is put is kept when the
	 * stocks move, as part of the route's shape. A first or last segment moves its end along the stock's side.
	 * @param {Handle} handle - the corner's handle
	 * @param {[number, number]} position
	 */
	dragBendTo(handle, position) {
		const corner = this.handles.indexOf(handle);
		this.#moveSegmentTo(corner - 1, position);
		this.#moveSegmentTo(corner, position);
		this._syncHandles();
	}

	/**
	 * @param {number} index - the segment's index in the path
	 * @param {[number, number]} position
	 */
	#moveSegmentTo(index, position) {
		const points = this.path.points;
		if (index === 0 || index === points.length - 2) {
			this.#moveEndSegmentTo(index === 0, position);
			return;
		}
		if (index < 1 || index > points.length - 3) {
			return;
		}
		const { from, to } = this.#endRects();
		const range = OrthogonalAutoPath.segmentRange(points, index, from, to, AutoFlowVisual.#routeMargin, []);
		const isHorizontal = points[index][1] === points[index + 1][1];
		const wanted = Math.round(position[isHorizontal ? 1 : 0]);
		const coordinate = range ? Math.min(range.high, Math.max(range.low, wanted)) : wanted;
		const moved = OrthogonalAutoPath.withSegmentAt(points, index, coordinate);
		const shape = OrthogonalAutoPath.shapeOf(moved);
		const segments = shape === this.#adjustments.shape ? [...this.#adjustments.segments] : [];
		segments[index] = range ? OrthogonalAutoPath.adjustmentInRange({ ...range, current: coordinate }) : null;
		this.#setAdjustments({ shape, segments });
		this.path = new OrthogonalPath(moved);
	}

	/**
	 * Slides the first or last segment sideways, moving its end along the side of its stock, as far as the stock
	 * reaches and the route keeps its shape. An unattached end moves freely. Where the end is put is kept.
	 * @param {boolean} isStart - the first segment, else the last
	 * @param {[number, number]} position
	 */
	#moveEndSegmentTo(isStart, position) {
		const points = this.path.points;
		const index = isStart ? 0 : points.length - 2;
		const [p, q] = [points[index], points[index + 1]];
		if (p[0] === q[0] && p[1] === q[1]) {
			return;
		}
		const dim = p[1] === q[1] ? 1 : 0;
		const stock = isStart ? this.getStartAttach() : this.getEndAttach();
		let wanted = Math.round(position[dim]);
		if (stock) {
			const rect = stock.getBoundRect();
			wanted = OrthogonalAutoPath.pointOnSide(rect, this.#currentSide(isStart, rect), position, AutoFlowVisual.#middleSnap)[dim];
		}
		// Go towards wanted for as long as the route keeps its shape
		const shape = OrthogonalAutoPath.shapeOf(points);
		let coordinate = p[dim];
		while (coordinate !== wanted) {
			// Whole pixels from here on, so it gets to wanted also from a coordinate that is not a whole number
			const next = wanted > coordinate ? Math.min(wanted, Math.floor(coordinate) + 1) : Math.max(wanted, Math.ceil(coordinate) - 1);
			if (OrthogonalAutoPath.shapeOf(OrthogonalAutoPath.withSegmentAt(points, index, next)) !== shape) {
				break;
			}
			coordinate = next;
		}
		const moved = OrthogonalAutoPath.withSegmentAt(points, index, coordinate);
		this.path = new OrthogonalPath(moved);
		const end = moved[isStart ? 0 : moved.length - 1];
		if (stock) {
			this.#endOffsets[isStart ? "start" : "end"] = translate(end, neg(stock.getPos()));
		}
	}

	/** Puts the middle segments back where the automatic route has them. */
	resetRoute() {
		this.#setAdjustments({ shape: "", segments: [] });
		const rerouted = this.#routeBetweenEnds();
		if (rerouted) {
			this.#setRoute(rerouted.route, rerouted, true);
		}
	}

	/**
	 * Whether point is on the flow's path, or its valve or variable.
	 * @param {Point} point
	 * @returns {boolean}
	 */
	isNear(point) {
		const points = this.path.points;
		const isNearSegment = points.slice(1).some((q, i) => {
			const p = points[i];
			const nearest = /** @type {Point} */ ([0, 1].map(d => Math.min(Math.max(p[d], q[d]), Math.max(Math.min(p[d], q[d]), point[d]))));
			return distance(nearest, point) <= 6;
		});
		return isNearSegment || distance(this.getVariablePos(), point) <= this.getRadius();
	}

	/** @param {{ shape: string, segments: (SegmentAdjustment | null)[] }} adjustments */
	#setAdjustments(adjustments) {
		this.#adjustments = adjustments;
		const isAdjusted = adjustments.segments.some(segment => segment);
		this.primitive.setAttribute("RouteAdjustments", isAdjusted ? JSON.stringify(adjustments) : "");
	}

	/**
	 * Drags the start or end handle the way the user does. When the other end is attached to a stock,
	 * the flow is rerouted so the dragged end can go anywhere.
	 * Stocks are divided into four triangles by their diagonals, one for each side. The flow leaves the other end's stock
	 * through the side whose triangle the mouse left it through, and enters a stock under the mouse through the side
	 * whose triangle the mouse is on, where along the side the mouse is.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 */
	dragEndTo(handle, position) {
		this.#routedInto = null;
		const fixedStock = handle === this.startHandle ? this.getEndAttach() : this.getStartAttach();
		const { minX, maxX, minY, maxY } = fixedStock?.getBoundRect() ?? {};
		const [x, y] = position;
		if (fixedStock && isInLimits(minX, x, maxX) && isInLimits(minY, y, maxY)) {
			this.#lastInside = position;
			this.dragHandleTo(handle, position);
			return;
		}
		if (fixedStock && this.#lastInside) {
			this.#leftThrough = OrthogonalAutoPath.sideCrossed(fixedStock.getBoundRect(), this.#lastInside, position);
			this.#lastInside = null;
		}
		if (!this.#rerouteTowards(handle, position) && !this.#rerouteFromOtherStock(handle, position)) {
			this.dragHandleTo(handle, position);
		}
	}

	/**
	 * The stock the end was routed into by the last dragEndTo, to attach to when it is dropped.
	 * @param {Handle} handle
	 * @returns {StockVisual | null}
	 */
	stockRoutedInto(handle) {
		const isDraggedEnd = handle === this.startHandle || handle === this.endHandle;
		return isDraggedEnd ? this.#routedInto : null;
	}

	/**
	 * Moves an end along with the stock it is attached to, rerouting the flow. It leaves and enters the stocks through
	 * the same sides as before, and keeps where the user put its ends and middle segments.
	 * @param {Handle} handle
	 * @param {[number, number]} position - where the end moves to if the flow cannot be rerouted
	 * @param {[number, number]} stockCenter
	 */
	moveWithStock(handle, position, stockCenter) {
		const rerouted = this.#routeBetweenEnds();
		if (rerouted) {
			this.#setRoute(rerouted.route, rerouted, true);
		} else if (!this.#rerouteFromOtherStock(handle, stockCenter)) {
			this.dragHandleTo(handle, position);
		}
	}

	/**
	 * The rects the flow goes between: the stocks it is attached to, and the points of its unattached ends.
	 * @returns {{ from: Rect, to: Rect }}
	 */
	#endRects() {
		const points = this.path.points;
		/** @type {(stock: StockVisual | null, point: Point) => Rect} */
		const rectOf = (stock, [x, y]) => stock ? stock.getBoundRect() : { minX: x, maxX: x, minY: y, maxY: y };
		return { from: rectOf(this.getStartAttach(), points[0]), to: rectOf(this.getEndAttach(), points[points.length - 1]) };
	}

	/**
	 * @param {Point[]} route - from start to end
	 * @param {{ from: Rect, to: Rect } | null} ends - what the route goes between, to place its middle segments
	 * where the user put them, if it has the shape they were put in, or else where the automatic route has them
	 * @param {boolean} [keepValve] - keep the valve on its segment, if the route has as many segments as before.
	 * Otherwise the valve goes on the longest segment, rather than e.g. a short one before a bend.
	 */
	#setRoute(route, ends, keepValve = false) {
		const segmentCountBefore = this.path.points.length - 1;
		const adjustments = OrthogonalAutoPath.shapeOf(route) === this.#adjustments.shape ? this.#adjustments.segments : [];
		const points = ends
			? OrthogonalAutoPath.placeMiddleSegments(route, ends.from, ends.to, AutoFlowVisual.#routeMargin, [], adjustments)
			: route;
		this.path = new OrthogonalPath(points);
		this._syncHandles();
		if (!keepValve || points.length - 1 !== segmentCountBefore) {
			this.#placeValveOnLongestSegment();
		}
	}

	#placeValveOnLongestSegment() {
		const points = this.path.points;
		const lengths = points.slice(1).map((point, i) => distance(points[i], point));
		this.valveIndex = lengths.indexOf(Math.max(...lengths));
		this.primitive.setAttribute("ValveIndex", this.valveIndex);
	}

	/**
	 * The side the flow now leaves the start stock through, or enters the end stock through.
	 * @param {boolean} isStart
	 * @param {Rect} rect - of the stock attached at that end
	 * @returns {Side}
	 */
	#currentSide(isStart, rect) {
		const points = this.path.points;
		const [[x0, y0], [x1, y1]] = isStart ? points.slice(0, 2) : points.slice(-2);
		if (x0 === x1 && y0 === y1) {
			return OrthogonalAutoPath.sideAt(rect, isStart ? [x0, y0] : [x1, y1]);
		}
		const direction = /** @type {Point} */ ([x1 - x0, y1 - y0]);
		return isStart ? OrthogonalAutoPath.sideLeftMoving(direction) : OrthogonalAutoPath.sideEnteredMoving(direction);
	}

	/**
	 * Where the user put an end on stock, or undefined for the middle of the side.
	 * @param {boolean} isStart
	 * @param {StockVisual} stock - attached at that end
	 * @returns {Point | undefined}
	 */
	#placedAt(isStart, stock) {
		const offset = this.#endOffsets[isStart ? "start" : "end"];
		return offset ? translate(stock.getPos(), offset) : undefined;
	}

	/**
	 * A route that leaves the start stock and enters the end stock through the sides it does now, where the user put
	 * the ends. An unattached end is reached from any direction.
	 * @returns {{ route: Point[], from: Rect, to: Rect } | null} null if no end is attached, or there is no route
	 */
	#routeBetweenEnds() {
		const startStock = this.getStartAttach();
		const endStock = this.getEndAttach();
		if (!startStock && !endStock) {
			return null;
		}
		const { from, to } = this.#endRects();
		/** @type {Side[]} */
		const allSides = ["left", "right", "top", "bottom"];
		const route = OrthogonalAutoPath.route(
			from, startStock ? [this.#currentSide(true, from)] : allSides,
			to, endStock ? [this.#currentSide(false, to)] : allSides, AutoFlowVisual.#routeMargin,
			{ fromAt: startStock ? this.#placedAt(true, startStock) : undefined, toAt: endStock ? this.#placedAt(false, endStock) : undefined }
		);
		return route ? { route, from, to } : null;
	}

	/**
	 * Routes the dragged end to position. If the other end is attached to a stock, it leaves that stock through the side
	 * the mouse left it through, or else the side it does now, where the user put the end if it is the same side.
	 * An unattached other end is left in any direction.
	 * Into a stock under position, it enters through the side whose triangle position is on, where along it position is,
	 * elsewhere, or if it cannot get there, it reaches position from any direction.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 * @returns {boolean} false if the flow cannot be rerouted, and was left as it was
	 */
	#rerouteTowards(handle, position) {
		const isStart = handle === this.startHandle;
		const fixedStock = isStart ? this.getEndAttach() : this.getStartAttach();
		const target = Visuals.attachablesAt(...position)
			.find(visual => visual.type === "stock" && visual !== fixedStock && !visual.isSelected()) ?? null;
		const points = this.path.points;
		const [fixedX, fixedY] = isStart ? points[points.length - 1] : points[0];
		const fixedRect = fixedStock ? fixedStock.getBoundRect() : { minX: fixedX, maxX: fixedX, minY: fixedY, maxY: fixedY };
		/** @type {Side[]} */
		const fixedSides = fixedStock
			? [this.#leftThrough ?? this.#currentSide(!isStart, fixedRect)]
			: ["left", "right", "top", "bottom"];
		const fromAt = fixedStock ? this.#placedAt(!isStart, fixedStock) : undefined;
		const margin = AutoFlowVisual.#routeMargin;
		if (target) {
			const targetRect = target.getBoundRect();
			const targetSide = OrthogonalAutoPath.sideAt(targetRect, position);
			const toAt = OrthogonalAutoPath.pointOnSide(targetRect, targetSide, position, AutoFlowVisual.#middleSnap);
			const route = OrthogonalAutoPath.route(fixedRect, fixedSides, targetRect, [targetSide], margin, { fromAt, toAt });
			if (route) {
				const ends = isStart ? { from: targetRect, to: fixedRect } : { from: fixedRect, to: targetRect };
				this.#setRoute(isStart ? route.reverse() : route, ends);
				this.#routedInto = target;
				return true;
			}
		}
		const [x, y] = position;
		const point = { minX: x, maxX: x, minY: y, maxY: y };
		const route = OrthogonalAutoPath.route(fixedRect, fixedSides, point, ["left", "right", "top", "bottom"], margin, { fromAt });
		if (!route) {
			return false;
		}
		this.#setRoute(isStart ? route.reverse() : route, isStart ? { from: point, to: fixedRect } : { from: fixedRect, to: point });
		return true;
	}

	/**
	 * Reroutes towards position, from the side of the other end's stock closest to it, if #rerouteTowards cannot.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 * @returns {boolean} false if the flow cannot be rerouted, and was left as it was
	 */
	#rerouteFromOtherStock(handle, position) {
		const route = this.#routeFromOtherStock(handle, position);
		if (!route) {
			return false;
		}
		this.#setRoute(route, null);
		return true;
	}

	/**
	 * A route from the stock the other end is attached to, to position: straight if position is beside the stock,
	 * else with one bend.
	 * @param {Handle} handle - the end that goes to position
	 * @param {[number, number]} position
	 * @returns {Point[] | null} from start to end, or null if the other end is not attached, or position is in its stock
	 */
	#routeFromOtherStock(handle, position) {
		const isStart = handle === this.startHandle;
		const stock = isStart ? this.getEndAttach() : this.getStartAttach();
		const { minX, maxX, minY, maxY } = stock ? stock.getBoundRect() : {};
		const [x, y] = position;
		const isInsideStock = stock && isInLimits(minX, x, maxX) && isInLimits(minY, y, maxY);
		if (!stock || isInsideStock) {
			return null;
		}
		const points = this.path.points;
		const attachedEnd = isStart ? points[points.length - 1] : points[0];
		/** @type {Point[]} */
		let route;
		if (isInLimits(minY, y, maxY) || isInLimits(minX, x, maxX)) {
			route = [stock.getFlowMountPos(position), position];
		} else {
			// Keep the side the flow leaves the stock from, and where along it if there already is a bend
			const hasBend = points.length === 3;
			const [centerX, centerY] = stock.getPos();
			let bend;
			if (this.path.segmentAxis(isStart ? points.length - 2 : 0) === "horizontal") {
				bend = [x, hasBend && isInLimits(minY, attachedEnd[1], maxY) ? attachedEnd[1] : centerY];
			} else {
				bend = [hasBend && isInLimits(minX, attachedEnd[0], maxX) ? attachedEnd[0] : centerX, y];
			}
			route = [stock.getFlowMountPos(bend), bend, position];
		}
		return isStart ? route.reverse() : route;
	}

	/**
	 * There is no BendHint in place of the cloud, so it is only hidden over a stock, to show that the end attaches there.
	 * @param {Handle} handle - the start or end handle
	 * @returns {boolean}
	 */
	_isCloudHidden(handle) {
		// An end routed into a stock sits on its edge, where isDraggedOverStock would not find it
		return this._draggedHandle === handle && (this.stockRoutedInto(handle) !== null || this.isDraggedOverStock(handle));
	}

	/** An automatic route has no bends added by hand, and none to remove */
	bendAction(handle, position) {
		return null;
	}

	/** An automatic route is kept as it is routed, with no bends to take out */
	removeBendsInLine(movedHandle) {
	}

	loadMiddlePoints() {
		super.loadMiddlePoints();
		const adjustments = this.primitive.getAttribute("RouteAdjustments");
		if (adjustments) {
			this.#adjustments = JSON.parse(adjustments);
		}
	}

	setStartAttach(new_start_attach) {
		this.#routedInto = null;
		this.#leftThrough = null;
		// A flow being drawn starts inside its stock, and leaves through the middle of the side the mouse leaves through
		const { minX, maxX, minY, maxY } = new_start_attach?.getBoundRect() ?? {};
		const [x, y] = this.startHandle.getPos();
		const isStartInside = new_start_attach && isInLimits(minX, x, maxX) && isInLimits(minY, y, maxY);
		this.#lastInside = isStartInside ? [x, y] : null;
		this.#endOffsets.start = new_start_attach && !isStartInside ? translate([x, y], neg(new_start_attach.getPos())) : null;
		super.setStartAttach(new_start_attach);
	}

	setEndAttach(new_end_attach) {
		this.#routedInto = null;
		this.#leftThrough = null;
		this.#lastInside = null;
		this.#endOffsets.end = new_end_attach ? translate(this.endHandle.getPos(), neg(new_end_attach.getPos())) : null;
		super.setEndAttach(new_end_attach);
	}

	/**
	 * A flow from a model saved without RouteAdjustments, e.g. from StochSD 22, keeps its middle segments where they
	 * are in between its stocks when they move, as if the user had put them there.
	 */
	keepLoadedRoute() {
		if (this.primitive.getAttribute("RouteAdjustments") != null) {
			return;
		}
		const points = this.path.points;
		const { from, to } = this.#endRects();
		const segments = points.slice(1).map((_, i) => {
			const range = OrthogonalAutoPath.segmentRange(points, i, from, to, AutoFlowVisual.#routeMargin, []);
			return range ? OrthogonalAutoPath.adjustmentInRange(range) : null;
		});
		this.#adjustments = { shape: OrthogonalAutoPath.shapeOf(points), segments };
	}
}
