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
	 * The start or end handle being dragged, whose cloud is hidden meanwhile if the BendHint is in its place.
	 * Not a private field, as updateGraphics runs in the constructor before fields are set.
	 * @type {Handle | null}
	 */
	_draggedHandle = null;
	/**
	 * A flow that is bent by hand, or one that routes itself if that is turned on in the preferences.
	 * @param {string} id
	 * @param {[number, number]} pos0
	 * @param {[number, number]} pos1
	 * @returns {FlowVisual}
	 */
	static create(id, pos0, pos1) {
		return Preferences.get("autoRouteFlows") ? new AutoFlowVisual(id, pos0, pos1) : new FlowVisual(id, pos0, pos1);
	}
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
	 * Pressing a cloud grabs the end it is on, which jumps to the mouse, rather than the whole flow.
	 * @param {JQuery.MouseDownEvent} event
	 */
	onMouseDown(event) {
		const handle = event.target === this.startCloud ? this.startHandle : event.target === this.endCloud ? this.endHandle : null;
		if (!handle || event.which !== mouse.left) {
			super.onMouseDown(event);
			return;
		}
		handle.onMouseDown(event);
		const offset = $(SVG.svgElement).offset();
		this.dragEndTo(handle, [event.pageX - offset.left, event.pageY - offset.top]);
		this.update();
		Visuals.connectionsAttachedTo(this).forEach(conn => conn.update());
	}

	/**
	 * @param {Handle | null} handle - the start or end handle being dragged, or null when it is dropped
	 */
	setDraggedHandle(handle) {
		this._draggedHandle = handle;
	}
	getPreviousHandle(anchor_id) {
		let anchors = this.getHandles();
		let anchor_ids = anchors.map(anchor => anchor.id);
		let prev_index = anchor_ids.indexOf(anchor_id) - 1;
		return prev_index >= 0 ? anchors[prev_index] : null;
	}

	/**
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 */
	dragHandleTo(handle, position) {
		const index = this.handles.findIndex(h => h == handle)
		if (index == -1) return;
		
		this.path.movePoint(index, position)
		this._syncHandles()
	}

	/**
	 * Drags a bend handle the way the user does.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 */
	dragBendTo(handle, position) {
		this.dragHandleTo(handle, position);
	}

	/**
	 * What right clicking does while the start or end is dragged to position: adds a bend where that end is,
	 * or removes the bend next to it if position is on it.
	 * @param {Handle} handle - the start or end handle being dragged
	 * @param {[number, number]} position
	 * @returns {"add" | "remove" | null} null if position is on the other end, with no bend to remove
	 */
	bendAction(handle, position) {
		const neighbor = handle === this.startHandle ? this.handles[1] : this.handles[this.handles.length - 2];
		if (distance(neighbor.getPos(), position) < FlowVisual.#bendRemoveDistance) {
			return this.handles.length > 2 ? "remove" : null;
		}
		return "add";
	}
	/** How close to the bend next to the dragged end the mouse must be for a right click to remove it */
	static #bendRemoveDistance = 10;

	/**
	 * Does the bendAction for position, while the start or end is dragged there.
	 * @param {Handle} handle - the start or end handle being dragged
	 * @param {[number, number]} position
	 */
	addOrRemoveBend(handle, position) {
		const isStart = handle === this.startHandle;
		const action = this.bendAction(handle, position);
		if (action === "remove") {
			if (isStart) {
				this.removeFirstBend();
			} else {
				this.removeLastBend();
			}
			this.dragEndTo(handle, handle.getPos());
			this.update();
		} else if (action === "add") {
			// The end may be held on its line away from the mouse, so the bend goes where the end is, and the end
			// then follows the mouse across the line
			if (isStart) {
				this.addFirstBend(handle.getPos());
			} else {
				this.addBend(handle.getPos());
			}
			this.dragEndTo(handle, position);
			this.update();
			this.selectWithOnlyHandle(handle);
		}
	}

	/**
	 * Drags the start or end handle the way the user does. The bend before it slides along, so the flow stays
	 * horizontal and vertical, and a straight flow from a stock stays in line with where it leaves the stock.
	 * @param {Handle} handle
	 * @param {[number, number]} position
	 */
	dragEndTo(handle, position) {
		this.dragHandleTo(handle, position);
	}

	/**
	 * Moves an end along with the stock it is attached to.
	 * @param {Handle} handle
	 * @param {[number, number]} position - where the end moves to
	 * @param {[number, number]} stockCenter
	 */
	moveWithStock(handle, position, stockCenter) {
		this.dragHandleTo(handle, position);
	}

	/**
	 * Removes bends that are (almost) in line with their neighbors, e.g. after a bend is pulled back.
	 * @param {Handle} movedHandle - nudged into line, rather than the points on the other side
	 */
	removeBendsInLine(movedHandle) {
		this.path.removeShortSegments(8, this.handles.indexOf(movedHandle));
		this._syncHandles();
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
			this._syncHandles();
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
		// needs to update Links a few times to follow along
		for (let i = 0; i < 4; i++) Visuals.updateTwoPointers();
	}

	setEndAttach(new_end_attach) {
		super.setEndAttach(new_end_attach);
		for (let i = 0; i < 4; i++) Visuals.updateTwoPointers();
	}
	#createBendHandle(index) {
		const handle = new Handle(this.id + ".bend" + index, [0,0], "bend", this);
		handle.setVisible(this.selected);
		return handle;
	}
	_syncHandles() {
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
	addBend(pos) {
		this.path.addBend(pos)
		this._syncHandles()
	}
	removeLastBend() {
		if (this.handles.length <= 2) return;
		this.path.removeLastBend();
		this._syncHandles();
	}
	/**
	 * Adds a bend just after the start. The valve stays on the segment it is on, which is now one further along.
	 * @param {[number, number]} pos
	 */
	addFirstBend(pos) {
		this.path.addFirstBend(pos);
		this.valveIndex += 1;
		this.primitive.setAttribute("ValveIndex", this.valveIndex);
		this._syncHandles();
	}
	/** Removes the bend just after the start. The valve stays on the segment it is on, which is now one earlier. */
	removeFirstBend() {
		if (this.handles.length <= 2) return;
		this.path.removeFirstBend();
		this.valveIndex = Math.max(0, this.valveIndex - 1);
		this.primitive.setAttribute("ValveIndex", this.valveIndex);
		this._syncHandles();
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
			this.addBend(point)
		}
		this.path.fitFirstAxisToPoints();
	}

	/** A flow bent by hand keeps its route as it was saved, so there is nothing to do once it is loaded */
	keepLoadedRoute() {
	}

	/**
	 * The stock the end was routed into by the last dragEndTo, to attach to when it is dropped. Flows bent by hand
	 * attach to the stock under their end instead.
	 * @param {Handle} handle
	 * @returns {StockVisual | null}
	 */
	stockRoutedInto(handle) {
		return null;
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

	/**
	 * Whether handle is being dragged and is over a stock it attaches to when dropped, found as attachHandle does.
	 * @param {Handle} handle - the start or end handle
	 * @returns {boolean}
	 */
	isDraggedOverStock(handle) {
		if (this._draggedHandle !== handle) {
			return false;
		}
		return Visuals.attachablesAt(...handle.getPos()).some(visual => !visual.isSelected() && visual.getType() === "stock");
	}

	/**
	 * Whether the cloud of an unattached start or end is hidden: while it is dragged, as the BendHint is in its place.
	 * With the hint turned off it is only hidden over a stock, to show that the end attaches there.
	 * Not a private method, as updateGraphics runs in the constructor.
	 * @param {Handle} handle - the start or end handle
	 * @returns {boolean}
	 */
	_isCloudHidden(handle) {
		return this._draggedHandle === handle && (Preferences.get("showFlowHint") || this.isDraggedOverStock(handle));
	}

	updateGraphics() {
		let points = this.getHandles().map(anchor => anchor.getPos());
		if (this.getStartAttach() == null && !this._isCloudHidden(this.startHandle)) {
			this.startCloud.setVisibility(true);
			this.startCloud.setPosition(points[0], points[1]);
		} else {
			this.startCloud.setVisibility(false);
		}
		if (this.getEndAttach() == null && !this._isCloudHidden(this.endHandle)) {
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

