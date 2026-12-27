class FlowVisual extends BaseConnection {
	/** @returns {VisualType} */
	get type() {
		return "flow";
	}
	/** @type {StockVisual} */
	_start_attach;
	/** @type {StockVisual} */
	_end_attach;
	/**
	 * Indices in path.points of the bends the user placed by right clicking, in order. Rerouting keeps the flow
	 * up to the last of them, and routes only on from there. Undefined until it is known, after loading,
	 * whether the saved bends are an automatic route.
	 * @type {number[] | undefined}
	 */
	#placedBends;
	/** Whether the user has dragged a bend of the automatic route, which is then kept when a stock moves */
	#isRouteAdjusted = false;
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
	constructor(id, pos0, pos1) {
		super(id, pos0, pos1);
		this.updateDefinitionError();
		
		/** @type {OrthogonalPath} */
		this.path = new OrthogonalPath(this.handles.map(h => h.getPos()));

		this.valveIndex; 	// index to indicate what in-between path valve is placed
		this.variableSide;	// bool to indicate what side of path variable is placed

		this.startCloud;
		this.endCloud;
		this.outerPath; 	// Black path element
		this.innerPath; 	// White path element
		this.arrowHeadPath; // Head of Arrow element
		this.flowPathGroup; // Group element with outer- inner- & arrowHeadPath within.
		this.valve;
		this.variable; 		// variable (only svg group-element with circle and text)
	}
	createInitialHandles(pos0, pos1) {
		super.createInitialHandles(pos0, pos1)
		/** @type {Handle[]} - start and end as first and last anchor */
		this.handles = [this.startHandle, this.endHandle]
	}
	isAcceptableStartAttach(attachVisual) {
		return attachVisual.getType() === "stock";
	}
	isAcceptableEndAttach(attachVisual) {
		return attachVisual.getType() === "stock";
	}
	getRadius() {
		return 20;
	}
	getHandles() {
		return this.handles;
	}

	/**
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 */
	dragHandleTo(handle, position) {
		const index = this.handles.findIndex(h => h == handle)
		if (index == -1) return;
		
		this.path.movePoint(index, position)
		this.#syncHandles()
	}

	/**
	 * Drags a bend the way the user does. The bends are then kept when a stock moves,
	 * until an end is dragged, which routes the flow anew.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 */
	dragBendTo(handle, position) {
		this.#isRouteAdjusted = true;
		this.dragHandleTo(handle, position);
	}

	/**
	 * Drags the start or end handle the way the user does. When the other end is attached to a stock
	 * and the user has placed no bends, the flow is rerouted so the dragged end can go anywhere.
	 * Stocks are divided into four triangles by their diagonals, one for each side. The flow leaves the other end's stock
	 * through the side whose triangle the mouse left it through, and enters a stock under the mouse through the side
	 * whose triangle the mouse is on, where along the side the mouse is. When the user has placed bends, the end is routed on from the last of them.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 */
	dragEndTo(handle, position) {
		this.#routedInto = null;
		if (this.#placedBendIndices().length > 0) {
			if (handle !== this.endHandle || !this.#rerouteFromPlacedBend(position)) {
				this.dragHandleTo(handle, position);
			}
			return;
		}
		const fixedStock = handle === this.startHandle ? this.getEndAttach() : this.getStartAttach();
		const { minX, maxX, minY, maxY } = fixedStock?.getBoundRect() ?? {};
		const [x, y] = position;
		if (fixedStock && isInLimits(minX, x, maxX) && isInLimits(minY, y, maxY)) {
			this.#lastInside = position;
			this.dragHandleTo(handle, position);
			return;
		}
		if (fixedStock && this.#lastInside) {
			this.#leftThrough = OrthogonalPath.sideCrossed(fixedStock.getBoundRect(), this.#lastInside, position);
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
	 * Moves an end along with the stock it is attached to. When both ends are attached and the user has neither placed
	 * nor dragged bends, the flow is rerouted, leaving and entering the stocks through the same sides as before.
	 * @param {Handle} handle
	 * @param {[number, number]} position - where the end moves to otherwise
	 * @param {[number, number]} stockCenter
	 */
	moveWithStock(handle, position, stockCenter) {
		if (this.#isRouteAdjusted) {
			this.dragHandleTo(handle, position);
			return;
		}
		if (this.#placedBendIndices().length > 0) {
			const endStock = this.getEndAttach();
			const isRerouted = handle === this.endHandle && endStock
				&& this.#rerouteFromPlacedBend(this.#placedAt(false, endStock) ?? stockCenter, endStock, this.#currentSide(false, endStock));
			if (!isRerouted) {
				this.dragHandleTo(handle, position);
			}
			return;
		}
		const route = this.#routeBetweenAttachedStocks();
		if (route) {
			this.#setRoute(route, true);
		} else if (!this.#rerouteFromOtherStock(handle, stockCenter)) {
			this.dragHandleTo(handle, position);
		}
	}

	/**
	 * Until it is known whether saved bends are an automatic route, a flow with more than one bend has them all placed.
	 * @returns {number[]}
	 */
	#placedBendIndices() {
		return this.#placedBends ?? this.#allBendIndices(this.path.points.length > 3);
	}

	/**
	 * @param {boolean} arePlaced
	 * @returns {number[]} the indices of all bends if arePlaced, else none
	 */
	#allBendIndices(arePlaced) {
		const bendCount = arePlaced ? this.path.points.length - 2 : 0;
		return Array.from({ length: bendCount }, (_, i) => i + 1);
	}

	/** After loading, finds out whether the saved bends are an automatic route, once both ends are attached. */
	#detectPlacedBends() {
		if (this.#placedBends !== undefined || !this.getStartAttach() || !this.getEndAttach()) {
			return;
		}
		const points = this.path.points;
		const route = points.length > 3 ? this.#routeBetweenAttachedStocks() : null;
		const isRoute = route?.length === points.length && route.every((point, i) => distance(point, points[i]) <= 1);
		this.#placedBends = this.#allBendIndices(points.length > 3 && !isRoute);
	}

	/**
	 * @param {Point[]} route
	 * @param {boolean} [keepValve] - keep the valve on its segment, if the route has as many segments as before.
	 * Otherwise the valve goes on the longest segment, rather than e.g. a short one before a bend.
	 */
	#setRoute(route, keepValve = false) {
		const segmentCountBefore = this.path.points.length - 1;
		this.path = new OrthogonalPath(route);
		this.#placedBends = [];
		this.#isRouteAdjusted = false;
		this.#syncHandles();
		if (!keepValve || route.length - 1 !== segmentCountBefore) {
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
	 * @param {StockVisual} stock - attached at that end
	 * @returns {Side}
	 */
	#currentSide(isStart, stock) {
		const points = this.path.points;
		const [[x0, y0], [x1, y1]] = isStart ? points.slice(0, 2) : points.slice(-2);
		if (x0 === x1 && y0 === y1) {
			return OrthogonalPath.sideAt(stock.getBoundRect(), isStart ? [x0, y0] : [x1, y1]);
		}
		const direction = /** @type {Point} */ ([x1 - x0, y1 - y0]);
		return isStart ? OrthogonalPath.sideLeftMoving(direction) : OrthogonalPath.sideEnteredMoving(direction);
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
	 * A route that leaves the start stock and enters the end stock through the sides it does now,
	 * where the user put the ends.
	 * @returns {Point[] | null} null if an end is not attached, or there is no route
	 */
	#routeBetweenAttachedStocks() {
		const startStock = this.getStartAttach();
		const endStock = this.getEndAttach();
		if (!startStock || !endStock) {
			return null;
		}
		return OrthogonalPath.route(
			startStock.getBoundRect(), [this.#currentSide(true, startStock)],
			endStock.getBoundRect(), [this.#currentSide(false, endStock)], FlowVisual.#routeMargin,
			{ fromAt: this.#placedAt(true, startStock), toAt: this.#placedAt(false, endStock) }
		);
	}

	/**
	 * Routes the dragged end to position, if the other end is attached to a stock. It leaves that stock through the side
	 * the mouse left it through, or else the side it does now, where the user put the end if it is the same side.
	 * Into a stock under position, it enters through the side whose triangle position is on, where along it position is,
	 * elsewhere, or if it cannot get there, it reaches position from any direction.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 * @returns {boolean} false if the flow cannot be rerouted, and was left as it was
	 */
	#rerouteTowards(handle, position) {
		const isStart = handle === this.startHandle;
		const fixedStock = isStart ? this.getEndAttach() : this.getStartAttach();
		if (!fixedStock) {
			return false;
		}
		const target = Visuals.attachablesAt(...position)
			.find(visual => visual.type === "stock" && visual !== fixedStock && !visual.isSelected()) ?? null;
		const fixedRect = fixedStock.getBoundRect();
		const fixedSide = this.#leftThrough ?? this.#currentSide(!isStart, fixedStock);
		const margin = FlowVisual.#routeMargin;
		if (target) {
			const targetRect = target.getBoundRect();
			const targetSide = OrthogonalPath.sideAt(targetRect, position);
			const toAt = OrthogonalPath.pointOnSide(targetRect, targetSide, position, FlowVisual.#middleSnap);
			const route = OrthogonalPath.route(fixedRect, [fixedSide], targetRect, [targetSide], margin, { fromAt: this.#placedAt(!isStart, fixedStock), toAt });
			if (route) {
				this.#setRoute(isStart ? route.reverse() : route);
				this.#routedInto = target;
				return true;
			}
		}
		const [x, y] = position;
		const point = { minX: x, maxX: x, minY: y, maxY: y };
		const route = OrthogonalPath.route(fixedRect, [fixedSide], point, ["left", "right", "top", "bottom"], margin, { fromAt: this.#placedAt(!isStart, fixedStock) });
		if (!route) {
			return false;
		}
		this.#setRoute(isStart ? route.reverse() : route);
		return true;
	}

	/**
	 * Reroutes towards position, from the side of the other end's stock closest to it, if #rerouteTowards cannot.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 * @returns {boolean} false if the flow cannot be rerouted, and was left as it was
	 */
	#rerouteFromOtherStock(handle, position) {
		const isStart = handle === this.startHandle;
		const stock = isStart ? this.getEndAttach() : this.getStartAttach();
		const { minX, maxX, minY, maxY } = stock ? stock.getBoundRect() : {};
		const [x, y] = position;
		const isInsideStock = stock && isInLimits(minX, x, maxX) && isInLimits(minY, y, maxY);
		if (!stock || isInsideStock) {
			return false;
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
		this.#setRoute(isStart ? route.reverse() : route);
		return true;
	}

	/**
	 * Removes bends that are (almost) in line with their neighbors, e.g. after a bend is pulled back.
	 * @param {Handle} movedHandle - nudged into line, rather than the points on the other side
	 */
	removeBendsInLine(movedHandle) {
		this.path.removeShortSegments(8, this.handles.indexOf(movedHandle));
		const lastBendIndex = this.path.points.length - 2;
		this.#placedBends = this.#placedBends?.filter(index => index <= lastBendIndex);
		this.#syncHandles();
	}

	/**
	 * Moves some or all handles by the same amount, e.g. when a selection is dragged.
	 * @param {Handle[]} handles
	 * @param {number} diffX
	 * @param {number} diffY
	 */
	moveHandlesBy(handles, diffX, diffY) {
		if (handles.length === this.handles.length) {
			this.path.translate(diffX, diffY);
			this.#syncHandles();
			return;
		}
		// Targets are taken before moving, since moving one handle slides its neighbors
		const targets = handles.map(handle => {
			const [x, y] = handle.getPos();
			return [x + diffX, y + diffY];
		});
		handles.forEach((handle, i) => this.dragHandleTo(handle, targets[i]));
	}

	syncHandleToPrimitive(handleType) {
		// Save bend points to primitive
		super.syncHandleToPrimitive(handleType);
		let middlePoints = "";
		for (let i = 1; i < this.handles.length-1; i++) {
			let pos = this.handles[i].getPos();
			let x = pos[0];
			let y = pos[1];
			middlePoints += `${x},${y} `;
		}
		this.primitive.setAttribute("MiddlePoints", middlePoints);
	}

	getLinkMountPos([xTarget, yTarget]) {
		// See "docs/code/mountPoints.svg" for math explanation 
		const [xCenter, yCenter] = this.getVariablePos();
		const rTarget = distance([xCenter, yCenter], [xTarget, yTarget]);
		const dXTarget = xTarget - xCenter;
		const dYTarget = yTarget - yCenter;
		const dXEdge = safeDivision(dXTarget * this.getRadius(), rTarget);
		const dYEdge = safeDivision(dYTarget * this.getRadius(), rTarget);
		const xEdge = dXEdge + xCenter;
		const yEdge = dYEdge + yCenter;
		return [xEdge, yEdge];
	}

	moveValve() {
		if (this.variableSide) {
			this.valveIndex = (this.valveIndex + 1) % (this.handles.length - 1);
		}
		this.variableSide = !this.variableSide;

		this.primitive.setAttribute("ValveIndex", this.valveIndex);
		this.primitive.setAttribute("VariableSide", this.variableSide);

		Visuals.updateAllExceptDisplays();
	}

	setStartAttach(new_start_attach) {
		super.setStartAttach(new_start_attach);
		this.#routedInto = null;
		this.#leftThrough = null;
		// A flow being drawn starts inside its stock, and leaves through the middle of the side the mouse leaves through
		const { minX, maxX, minY, maxY } = new_start_attach?.getBoundRect() ?? {};
		const [x, y] = this.startHandle.getPos();
		const isStartInside = new_start_attach && isInLimits(minX, x, maxX) && isInLimits(minY, y, maxY);
		this.#lastInside = isStartInside ? [x, y] : null;
		this.#endOffsets.start = new_start_attach && !isStartInside ? translate([x, y], neg(new_start_attach.getPos())) : null;
		this.#detectPlacedBends();
		// needs to update Links a few times to follow along
		for (let i = 0; i < 4; i++) Visuals.updateTwoPointers();
	}

	setEndAttach(new_end_attach) {
		super.setEndAttach(new_end_attach);
		this.#routedInto = null;
		this.#leftThrough = null;
		this.#lastInside = null;
		this.#endOffsets.end = new_end_attach ? translate(this.endHandle.getPos(), neg(new_end_attach.getPos())) : null;
		this.#detectPlacedBends();
		for (let i = 0; i < 4; i++) Visuals.updateTwoPointers();
	}
	#createBendHandle(index) {
		return new Handle(this.id + ".bend" + index, [0,0], "bend", this)
	}
	#syncHandles() {
		const points = this.path.points
		while (this.handles.length < points.length) {
			this.handles.splice(-1, 0, this.#createBendHandle(this.handles.length-2))
		}
		while (this.handles.length > points.length) {
			this.handles.splice(-2, 1)[0].remove()
		}
		points.forEach((point, i) => this.handles[i].setPos(point))
		// The valve must stay on a segment that still exists
		const lastSegmentIndex = this.handles.length - 2;
		if (this.valveIndex > lastSegmentIndex) {
			this.valveIndex = lastSegmentIndex;
			this.primitive.setAttribute("ValveIndex", this.valveIndex);
		}
	}
	/**
	 * Places a bend by hand, where the flow now ends if its last segment is straight, else at pos.
	 * If the flow goes into a stock, its last bend is placed instead, if it has one.
	 * The flow is kept as it is up to the bend, and is routed on from there when the end moves.
	 * @param {Point} pos
	 */
	addBend(pos) {
		const points = this.path.points;
		if (this.#routedInto) {
			const lastBend = points.length - 2;
			if (lastBend > 0 && !this.#placedBendIndices().includes(lastBend)) {
				this.#placedBends = [...this.#placedBendIndices(), lastBend];
			}
			return;
		}
		const [[x0, y0], [x1, y1]] = points.slice(-2);
		const isLastSegmentStraight = x0 === x1 || y0 === y1;
		this.#placedBends = [...this.#placedBendIndices(), points.length - 1];
		this.path.addBend(isLastSegmentStraight ? [x1, y1] : pos);
		this.#syncHandles();
	}

	/**
	 * Removes the last bend placed by hand, together with the route after it. The caller reroutes the end.
	 */
	removeLastBend() {
		if (this.handles.length <= 2) return;
		const placedBends = this.#placedBendIndices();
		const lastPlaced = placedBends.at(-1);
		if (lastPlaced === undefined) {
			this.path.removeLastBend();
		} else {
			const points = this.path.points;
			this.path = new OrthogonalPath([...points.slice(0, lastPlaced), points[points.length - 1]]);
			this.#placedBends = placedBends.slice(0, -1);
		}
		this.#syncHandles();
	}

	/**
	 * Where the bend that removeLastBend removes is, so the user can right click it to remove it.
	 * @returns {Point}
	 */
	lastBendPos() {
		const points = this.path.points;
		return points[this.#placedBendIndices().at(-1) ?? points.length - 2];
	}

	/**
	 * Routes the end on from the last bend placed by hand, keeping the flow as it is up to there.
	 * It turns at the bend, and enters a stock as in dragEndTo, or reaches position from any direction.
	 * @param {[number, number]} position - also where along its side to enter stock
	 * @param {StockVisual} [stock] - the stock to enter, by default the one under position
	 * @param {Side} [side] - the side to enter stock through, by default the one whose triangle position is on
	 * @returns {boolean} false if the flow cannot be rerouted, and was left as it was
	 */
	#rerouteFromPlacedBend(position, stock, side) {
		const points = this.path.points;
		const bendIndex = /** @type {number} */ (this.#placedBendIndices().at(-1));
		const kept = points.slice(0, bendIndex + 1);
		const [[x0, y0], [x1, y1]] = kept.slice(-2);
		/** @type {Side[]} */
		const turns = x0 === x1 ? ["left", "right"] : ["top", "bottom"];
		const bend = { minX: x1, maxX: x1, minY: y1, maxY: y1 };
		const startStock = this.getStartAttach();
		const target = stock ?? Visuals.attachablesAt(...position)
			.find(visual => visual.type === "stock" && visual !== startStock && !visual.isSelected()) ?? null;
		const obstacles = startStock && startStock !== target ? [startStock.getBoundRect()] : [];
		const margin = FlowVisual.#routeMargin;
		let route = null;
		if (target) {
			const targetRect = target.getBoundRect();
			const targetSide = side ?? OrthogonalPath.sideAt(targetRect, position);
			const toAt = OrthogonalPath.pointOnSide(targetRect, targetSide, position, stock ? 0 : FlowVisual.#middleSnap);
			route = OrthogonalPath.route(bend, turns, targetRect, [targetSide], margin, { obstacles, toAt });
		}
		const isIntoTarget = route !== null;
		if (!route && !stock) {
			const [x, y] = position;
			const point = { minX: x, maxX: x, minY: y, maxY: y };
			route = OrthogonalPath.route(bend, turns, point, ["left", "right", "top", "bottom"], margin, { obstacles });
		}
		if (!route) {
			return false;
		}
		this.path = new OrthogonalPath([...kept, ...route.slice(1)]);
		this.#isRouteAdjusted = false;
		this.#syncHandles();
		this.#placeValveOnLongestSegment();
		if (!stock) {
			this.#routedInto = isIntoTarget ? target : null;
		}
		return true;
	}

	/**
	 * @param {string} middlePointsString 
	 * @returns {[number, number][]}
	 */
	#parseMiddlePoints(middlePointsString) {
		if (!middlePointsString) return [];
		return middlePointsString.trim()    		// input: "15,17 19,12 "
            .split(" ")                   			// ["15,17", "19,12"]
            .map(stringPos => stringPos.split(",")) // [["15", "17"], ["19", "12"]]
		    .map(dim => [parseInt(dim[0]), parseInt(dim[1])]);  // [[15,17], [19,12]]
	}

	loadMiddlePoints() {
		const middlePointsString = this.primitive.getAttribute("MiddlePoints");
		const points = this.#parseMiddlePoints(middlePointsString);
		for (let point of points) {
			this.path.addBend(point);
		}
		this.path.fitFirstAxisToPoints();
		this.#syncHandles();
	}

	getBoundRect() {
		let pos = this.getVariablePos();
		let radius = this.getRadius();
		return {
			"minX": pos[0] - radius,
			"maxX": pos[0] + radius,
			"minY": pos[1] - radius,
			"maxY": pos[1] + radius
		};
	}

	getValvePos() {
		let points = this.getHandles().map(anchor => anchor.getPos());
		let valveX = (points[this.valveIndex][0] + points[this.valveIndex + 1][0]) / 2;
		let valveY = (points[this.valveIndex][1] + points[this.valveIndex + 1][1]) / 2;
		return [valveX, valveY];
	}

	getValveRotation() {
		let points = this.getHandles().map(anchor => anchor.getPos());
		let dir = neswDirection(points[this.valveIndex], points[this.valveIndex + 1]);
		let valveRot = 0;
		if (dir == "north" || dir == "south") {
			valveRot = 90;
		}
		return valveRot;
	}

	/** @returns {[number, number]} */
	getVariablePos() {
		let points = this.getHandles().map(anchor => anchor.getPos());
		let dir = neswDirection(points[this.valveIndex], points[this.valveIndex + 1]);
		let variableOffset = [0, 0];
		if (dir == "north" || dir == "south") {
			if (this.variableSide) {
				variableOffset = [this.getRadius(), 0];
			} else {
				variableOffset = [-this.getRadius(), 0];
			}
		} else {
			if (this.variableSide) {
				variableOffset = [0, -this.getRadius()];
			} else {
				variableOffset = [0, this.getRadius()];
			}
		}
		let [valveX, valveY] = this.getValvePos();
		return [valveX + variableOffset[0], valveY + variableOffset[1]];
	}
	/**
	 * Index into the name positions (below, right, above, left) of the side of the variable where the valve is
	 * @returns {number}
	 */
	getValveSide() {
		let [valveX, valveY] = this.getValvePos();
		let [varX, varY] = this.getVariablePos();
		if (valveY > varY) return 0; // below
		if (valveX > varX) return 1; // right
		if (valveY < varY) return 2; // above
		return 3; // left
	}
	/** Places the name like for a variable, but further out on the side of the valve so it does not overlap it */
	updateNamePosition() {
		const namePosList = [[0, 34], [23, 5], [0, -25], [-23, 5]];
		const valveNamePosList = [[0, 40], [31, 5], [0, -33], [-31, 5]];
		const valveSide = this.getValveSide();
		this.namePosList = namePosList.map((pos, i) => i === valveSide ? valveNamePosList[i] : pos);
		super.updateNamePosition();
	}
	setColor(color) {
		this.color = color;
		this.primitive.setAttribute("Color", this.color);
		this.startCloud.setAttribute("stroke", color);
		this.endCloud.setAttribute("stroke", color);
		this.outerPath.setAttribute("stroke", color);
		this.arrowHeadPath.setAttribute("stroke", color);
		this.valve.setAttribute("stroke", color);
		this.variable.getElementsByClassName("element")[0].setAttribute("stroke", color);
		this.variable.getElementsByClassName("highlight")[0].setAttribute("fill", color);
		this.name_element.setAttribute("fill", color);
		this.getHandles().map(anchor => anchor.setColor(color));
		// The icons are white while selected, and get their color back in unselect
		if (!this.selected) {
			this.icons.setColor(color);
		}
		findGhostsOfID(this.id).forEach(ghostId => Visuals.getOnePointer(ghostId)?.setColor(this.color));
	}

	makeGraphics() {
		this.startCloud = SVG.cloud(this.color, defaultFill, { "class": "element" });
		this.endCloud = SVG.cloud(this.color, defaultFill, { "class": "element" });
		this.outerPath = SVG.widePath(5, this.color, { "class": "element" });
		this.innerPath = SVG.widePath(3, "white"); // Must have white otherwise path is black
		this.arrowHeadPath = SVG.arrowHead(this.color, defaultFill, { "class": "element" });
		this.flowPathGroup = SVG.group([this.startCloud, this.endCloud, this.outerPath, this.innerPath, this.arrowHeadPath]);
		this.valve = SVG.valve(this.color, defaultFill);
		this.name_element = SVG.text(0, -this.getRadius(), "variable", "name_element");
		this.icons = SVG.icons(defaultStroke, defaultFill, "icons");
		this.variable = SVG.group([
			SVG.circle(0, 0, this.getRadius(), this.color, "white", "element"),
			SVG.circle(0, 0, this.getRadius() - 2, "none", this.color, "highlight"),
			this.icons,
			this.name_element
		]);
		this.icons.setColor("white");
		this.valveIndex = 0;
		this.variableSide = false;

		$(this.name_element).dblclick((event) => {
			this.nameDoubleClick();
		});

		this.group = SVG.append(SVG.flowLayer, SVG.group([this.flowPathGroup, this.valve, this.variable]));
		this.group.setAttribute("node_id", this.id);

		$(this.group).dblclick(() => {
			this.doubleClick(this.id);
		});
		this.updateGraphics();
	}

	getDirection() {
		// This function is used to determine which way the arrowHead should aim 
		let points = this.getHandles().map(anchor => anchor.getPos());
		let len = points.length;
		let p1 = points[len - 1];
		let p2 = points[len - 2];
		return [p2[0] - p1[0], p2[1] - p1[1]];
	}

	shortenLastPoint(shortenAmount) {
		let points = this.getHandles().map(anchor => anchor.getPos());
		let last = points[points.length - 1];
		let secondLast = points[points.length - 2];
		let sine = sin(last, secondLast);
		let cosine = cos(last, secondLast);
		let newLast = rotate([shortenAmount, 0], sine, cosine);
		newLast = translate(newLast, last);
		points[points.length - 1] = newLast;
		return points;
	}

	update() {
		// This function is similar to TwoPointer::update but it takes attachments into account

		// Get start position from attach
		// _start_attach is null if we are not attached to anything

		let points = this.getHandles().map(anchor => anchor.getPos());
		let connectionStartPos = points[1];
		let connectionEndPos = points[points.length - 2];

		if (this.getStartAttach() != null && this.startHandle != null) {
			let oldPos = this.startHandle.getPos();
			let newPos = this.getStartAttach().getFlowMountPos(connectionStartPos);
			if (oldPos[0] != newPos[0] || oldPos[1] != newPos[1]) {
				this.dragHandleTo(this.startHandle, newPos);
			}
		}
		if (this.getEndAttach() != null && this.endHandle != null) {
			let oldPos = this.endHandle.getPos();
			let newPos = this.getEndAttach().getFlowMountPos(connectionEndPos);
			if (oldPos[0] != newPos[0] || oldPos[1] != newPos[1]) {
				this.dragHandleTo(this.endHandle, newPos);
			}
		}
		super.update();
		// update anchors 
		this.getHandles().map(anchor => anchor.updatePosition());

		if (this.primitive && this.icons) {
			const hasDefError = DefinitionError.has(this.primitive);
			this.icons.set("questionmark", hasDefError ? "visible" : "hidden");
			this.icons.set("dice", (!hasDefError && hasRandomFunction(getValue(this.primitive))) ? "visible" : "hidden");
		}
		findGhostsOfID(this.id).forEach(ghostId => Visuals.getOnePointer(ghostId)?.update());
	}

	updateGraphics() {
		let points = this.getHandles().map(anchor => anchor.getPos());
		if (this.getStartAttach() == null) {
			this.startCloud.setVisibility(true);
			this.startCloud.setPosition(points[0], points[1]);
		} else {
			this.startCloud.setVisibility(false);
		}
		if (this.getEndAttach() == null) {
			this.endCloud.setVisibility(true);
			this.endCloud.setPosition(points[points.length - 1], points[points.length - 2]);
		} else {
			this.endCloud.setVisibility(false);
		}
		this.outerPath.setPoints(this.shortenLastPoint(12));
		this.innerPath.setPoints(this.shortenLastPoint(8));
		this.arrowHeadPath.setPosition(points[points.length - 1], this.getDirection());

		let [valveX, valveY] = this.getValvePos();
		let valveRot = this.getValveRotation();
		let [varX, varY] = this.getVariablePos();
		SVG.transform(this.valve, valveX, valveY, valveRot, 1);
		SVG.translate(this.variable, varX, varY);
		if (this.name_pos !== undefined) {
			this.updateNamePosition();
		}
		// Update
		this.startCloud.update();
		this.endCloud.update();
		this.outerPath.update();
		this.innerPath.update();
		this.arrowHeadPath.update();
	}

	unselect() {
		super.unselect();
		this.variable.getElementsByClassName("highlight")[0].setAttribute("visibility", "hidden");
		this.icons.setColor(this.color);
	}

	select() {
		super.select();
		this.variable.getElementsByClassName("highlight")[0].setAttribute("visibility", "visible");
		this.icons.setColor("white");
	}

	doubleClick() {
		openPrimitiveDialog(this.id);
	}
}

