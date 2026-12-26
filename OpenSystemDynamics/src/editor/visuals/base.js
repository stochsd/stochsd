class BaseVisual {
	/** @type {boolean} */
	isGhost
	/**
	 * @param {string} id 
	 * @param {[number, number]} pos 
	 */
	constructor(id, pos) {
		this.id = id;
		this.selected = false;
		this.name_radius = 30;
		this.superClass = "baseobject";
		this.color = defaultStroke;
		// Warning: this.primitive can be null, since all DIM objects does not have a IM object such as anchors and flow_auxiliarys
		// We should therefore check if this.primitive is null, in case we dont know which class we are dealing with
		this.primitive = findID(this.id);

		this.elements = [];
		this.selectElements = [];
		/** @type {Icons} */
		this.icons; 	// SVG.group with icons such as ghost and questionmark
		/** @type {SVGGElement} */
		this.group = null;

		this.namePosList = [[0, this.name_radius + 8], [this.name_radius, 0], [0, -this.name_radius], [-this.name_radius, 0]];
	}

	setColor(color) {
		this.color = color;
		if (this.isGhost) {
			this.color = findID(this.primitive.getAttribute("Source")).getAttribute("Color")
		}
		for (let element of this.elements) {
			if (element.getAttribute("class") == "element") {
				element.setAttribute("stroke", this.color);
			} else if (element.getAttribute("class") == "name_element") {
				element.setAttribute("fill", this.color);
			} else if (element.getAttribute("class") == "highlight") {
				element.setAttribute("fill", this.color);
			}
		}
		// Handle has no primitive
		// TODO: this should be replaced with a subscribe pattern instead - where plots can subscribe to primitives
		this.primitive?.setAttribute("Color", this.color);
		if (this.color) {
			Visuals.displaysShowing(this.id).forEach(display => display.render());
		}
		// The icons are white while selected, and get their color back in unselect
		if (!this.selected) {
			this.icons?.setColor(this.color);
		}
		if (!this.isGhost) {
			findGhostsOfID(this.id).forEach(ghostId => Visuals.getOnePointer(ghostId)?.setColor(this.color));
			Visuals.onePointers()
				.filter(visual => visual instanceof NumberboxVisual && visual.targetID == this.id)
				.forEach(numberbox => numberbox.setColor());
		}
	}

	updateDefinitionError() {
		/** @type {VisualType[]} */
		let definitionErrorTypes = ["stock", "variable", "constant", "flow", "converter"];
		if (definitionErrorTypes.includes(this.type)) {
			DefinitionError.check(this.primitive);
			DefinitionError.has(this.primitive);
		}
	}

	/**
	 * The rect where the mouse can click to create connections, e.g. {"minX": 10, "maxX": 20, "minY": 40, "maxY": 50}.
	 * Must be overridden.
	 * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
	 */
	getBoundRect() {
		throw new Error(`${this.constructor.name} must define getBoundRect()`);
	}

	getLinkMountPos(closeToPoint) {
		return this.getPos();
	}

	isSelected() {
		return this.selected;
	}

	/** Updates the selection when this visual is clicked */
	onMouseDown(event) {
		mouse.lastClickedPrimitive = this;
		if (event.which === mouse.left) {
			if (Visuals.selectedHandle()) {
				Visuals.unselectAll();
			}
			if (this.isSelected()) {
				if (event.shiftKey) {
					this.unselect();
				}
			} else {
				if (!event.shiftKey) {
					Visuals.unselectAllExcept(this.id);
				}
				this.select();
			}
			mouse.clickedOnObject = true
		}
	}

	/**
	 * True once this visual has been removed from the diagram.
	 * Connections can still refer to a removed visual while they are being removed themselves, e.g. during undo.
	 */
	isRemoved() {
		return Visuals.get(this.id) !== this;
	}

	/** Removes this visual from the diagram. The primitive in the model is not affected */
	remove() {
		this.clean();
		Visuals.remove(this.id);
	}
	clean() {
		this.clearImage();
	}
	clearImage() {
		// Do the cleaning
		for (let i in this.selectElements) {
			this.selectElements[i].remove();
		}
		for (let key in this.elements) {
			this.elements[key].remove();
		}
		if (!this.group)
			console.log(this.id, this.name, this.type);
		this.group.remove();
	}
	doubleClick() {
		// This function has to be overridden
	}
	afterMove(diff_x, diff_y) {
		// Override this		
	}
	attachEvent() {
		// This happens every time a connection is connected or disconnected
		// Or when the connections starting point is connected or disconnected
		// Override this
	}
	get name_pos() {
		return this._name_pos;
	}

	set name_pos(value) {
		//~ alert("name pos for "+this.id+" "+getStackTrace());
		//~ do_global_log("updating name pos to "+value);
		this._name_pos = Number(value);
		if (this.primitive) {
			this.primitive.setAttribute("RotateName", value.toString());
		}
	}

	/** Moves the name to the next position: below, right, above, left */
	rotateName() {
		this.name_pos = (this.name_pos + 1) % this.namePosList.length || 0;
		this.updateNamePosition();
	}

	/** Places the name element according to name_pos */
	updateNamePosition() {
		// Some objects does not have name element
		if (this.name_element == null) {
			return;
		}
		let [x, y] = this.namePosList[this.name_pos];
		// Text anchor for each name position: below, right, above, left
		let textAnchors = ["middle", "start", "middle", "end"];
		this.name_element.setAttribute("x", x);
		this.name_element.setAttribute("y", y);
		this.name_element.setAttribute("text-anchor", textAnchors[this.name_pos]);
	}
	getType() {
		return this.type;
	}
	nameDoubleClick() {

		if (this.isGhost) {
			errorPopUp("You must rename a ghost by renaming the original.");
			return;
		}
		let id = this.id
		definitionEditor.open(id, ".name-field");
		event.stopPropagation();
	}

	setName(new_name) {
		if (this.name_element == null) {
			do_global_log("Element has no name");
			return;
		}
		this.name_element.innerHTML = new_name;
		Visuals.displays().forEach(display => display.updateChart());
	}

	attributeChangeHandler(attributeName, value) {
		// Override this
	}
}

class OnePointer extends BaseVisual {
	/** @returns {VisualType} Must be overridden by each concrete visual */
	get type() {
		throw new Error(`${this.constructor.name} must define get type()`);
	}
		/**
	 * @param {string} id 
	 * @param {[number, number]} pos 
	 */
	constructor(id, pos, extras = false) {
		super(id, pos);
		Visuals.addOnePointer(this);
		this.id = id;
		this.elements = [];
		this.selectElements = [];
		this.group = null;
		this.superClass = "OnePointer";
		this.draggable = true; // Default value, change it afterwards if you want
		this.pos = pos;
		/** @type {boolean} */
		this.isGhost = false; // Default value
		if (extras != false) {
			do_global_log("has extras");
			if ("isGhost" in extras) {
				this.isGhost = extras["isGhost"];
			}
		}
		do_global_log("is ghost " + this.isGhost);

		this.loadImage();

		this.select();

		// Handled for when attribute changes in corresponding SimpleNode
		this.changeAttributeHandler = (attribute, value) => {
			if (attribute == "name") {
				this.setName(value);
			}
		}
	}

	getBoundRect() {
		let [x, y] = this.getPos();
		return { "minX": x - 10, "maxX": x + 10, "minY": y - 10, "maxY": y + 10 };
	}
	/** @param {[number, number]} pos */
	setPos(pos) {
		if (pos[0] == this.pos[0] && pos[1] == this.pos[1]) {
			// If the position has not changed we should not update it
			// This turned out to be a huge optimisation
			return;
		}
		// Recreating the array is intentional to avoid copying a reference
		//~ alert(" old pos "+this.pos[0]+","+this.pos[1]+" new pos "+pos[0]+","+pos[1]);
		this.pos = [pos[0], pos[1]];
	}

	/** @returns {[number, number]} */
	getPos() {
		// This must be done by splitting up the array and joining it again to avoid sending a reference
		// Earlier we had a bug that was caused by getPos was sent as reference and we got unwanted updates of the values
		return [this.pos[0], this.pos[1]];
	}


	loadImage() {
		let elements = this.getImage();
		this.elements = elements;
		for (let key in elements) {
			if (elements[key].getAttribute("class") == "highlight") {
				this.selectElements.push(elements[key]);
			}
		}
		for (let key in elements) {
			if (elements[key].getAttribute("class") == "icons") {
				this.icons = this.elements[key]
				break;
			}
		}
		if (this.isGhost && this.icons) {
			this.icons.set("ghost", "visible");
		}
		// Set name element
		this.name_element = null;
		for (let key in elements) {
			if (elements[key].getAttribute("class") == "name_element") {
				this.name_element = elements[key];
				$(this.name_element).dblclick((event) => {
					this.nameDoubleClick();
				});
			}
		}
		this.group = SVG.append(this.getLayer(), SVG.group(this.elements));
		if (!this.group)
			console.log("group", this.id, this.primitive, this.name, this.type, this.getLayer() ,this.group);
		this.group.setAttribute("node_id", this.id);

		this.update();

		for (let key in this.elements) {
			let element = this.elements[key];
			$(element).on("mousedown", (event) => {
				this.onMouseDown(event);
			});
		}
		$(this.group).dblclick((event) => {
			if (!$(event.target).hasClass("name_element")) {
				this.doubleClick(this.id);
			}
		});
	}
	/**
	 * The layer the visual's group is appended to, e.g. SVG.stockLayer. Must be overridden
	 * @returns {SVGGElement}
	 */
	getLayer() {
		throw new Error(`${this.constructor.name} must define getLayer()`);
	}

	select() {
		this.selected = true;
		for (let i in this.selectElements) {
			this.selectElements[i].setAttribute("visibility", "visible");
		}
		if (this.icons) {
			this.icons.setColor("white");
		}
	}
	unselect() {
		this.selected = false;
		for (let i in this.selectElements) {
			this.selectElements[i].setAttribute("visibility", "hidden");
		}
		if (this.icons) {
			this.icons.setColor(this.color);
		}
	}
	update() {
		this.group.setAttribute("transform", "translate(" + this.pos[0] + "," + this.pos[1] + ")");

		let prim = this.isGhost ? findID(this.primitive.getAttribute("Source")) : this.primitive;
		if (this.icons && prim) {
			const hasDefError = DefinitionError.has(prim);
			this.icons.set("questionmark", hasDefError ? "visible" : "hidden");
			this.icons.set("dice", (!hasDefError && hasRandomFunction(getValue(prim))) ? "visible" : "hidden");
		}

		if (!this.isGhost) {
			this.updateGhosts();
		}
	}
	updateGhosts() {
		let ghostIds = findGhostsOfID(this.id);
		ghostIds.map(gId => {
			Visuals.getOnePointer(gId)?.update();
		});
	}
	updatePosition() {
		this.update();
	}
	/** @param {number} diff_x @param {number} diff_y */
	moveBy(diff_x, diff_y) {
		let primitive = findID(this.id);
		if (primitive) {
			// If its a real primitive (stoch, variable etc) update it in the engine
			let oldPos = getCenterPosition(primitive);
			let newPos = [oldPos[0] + diff_x, oldPos[1] + diff_y];
			setCenterPosition(primitive, newPos);
			this.updatePosition();
			this.afterMove(diff_x, diff_y);
		}
	}
	/**
	 * The SVG elements the visual is drawn with. Must be overridden
	 * @returns {SVGElement[]}
	 */
	getImage() {
		throw new Error(`${this.constructor.name} must define getImage()`);
	}
}


function safeDivision(nominator, denominator) {
	// Make sure division by Zero does not happen 
	return denominator == 0 ? 9999999 : (nominator / denominator);
}

function sign(value) {
	return (value < 0) ? -1 : 1;
}

