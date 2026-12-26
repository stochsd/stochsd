class ConverterDialog extends jqDialog {
	constructor() {
		super();
		// [number,number][]
		this.currentValues = [];
		this.setHtml(`
			<div style="display: grid; grid-template-columns: auto auto; grid-gap: 1rem; max-height: 80vh;">
				<div class="primitive-settings" style="padding: 1rem 0;">
						<b>Name:</b><br/>
						<input class="name-field cm-primitive" style="width: 100%;" type="text" value=""><br/><br/>
						<div style="display: flex; justify-content: space-between; width: 100%; align-items: baseline;">
							<b>Definition:</b><span>${this.renderHelpButtonHtml("converter-help")}</span>
						</div>
						<textarea class="value-field" style="width: 300px; height: 200px;"></textarea>
						<p class="in-link" style="font-weight:bold; margin:5px 0px">Ingoing Link </p>
						<div style="display: flex; padding-top: 0.5rem;">
							<b>Note:</b>
						</div>
						<textarea class="note-field" style="width:290px; resize:none; field-sizing:content; min-height:2lh;" rows="2"></textarea>
						
					</div>
					<div id="converter-plot-div" style="align-self: start; height: 400px;">
						<!-- Add plot here with code -->
					</div>
				</div>
			</div>
		`);

		this.setHelpButtonInfo("converter-help", "Converter Help", `<div style="max-width: 400px;">
			<p>The converter is a table look-up function that converts the values X<sub>i</sub> from the input (the linked-in primitive) to the output values Y<sub>i</sub> from the converter.</p>
			<p>
				<b>Definition:</b></br>
				&nbsp &nbsp <span style="font-family: monospace;" >
				${["1", "2", undefined, "n"].map(e => e ? `<span class="cm-x">X<sub>${e}</sub></span>,<span class="cm-y">Y<sub>${e}</sub></span>` : "...").join("; ")}
				</span>
				&nbsp &nbsp &nbsp (Often <span>X is time)
				</br>
				</br>
				<b>Example:</b></br>
				&nbsp &nbsp <span style="font-family: monospace;" >
				${[[0, 0], [1, 1], [2, 4], [3, 9]].map(e => `<span class="cm-x">${e[0]}</span>,<span class="cm-y">${e[1]}</span>`).join("; ")}
				</span>
			</p>
			<b>Key bindings:</b>
			<ul style="margin: 0.5em 0;">
				<li>${keyHtml("Esc")} &rarr; Cancels changes</li>
				<li>${keyHtml("Enter")} &rarr; Applies changes</li>
				<li>${keyHtml(["Shift", "Enter"])} &rarr; Adds new line</li>
				<li>${keyHtml(["Ctrl", "v"])} &rarr; Paste (you can paste two columns from spreadsheet program)</li>
			</ul>
			${noteHtml("Comments are not allowed in the converter.")}
		</div>
		`)

		this.inLinkParagraph = $(this.dialogContent).find(".in-link").get(0);
		this.valueField = $(this.dialogContent).find(".value-field").get(0);
		this.cmValueField = new CodeMirror.fromTextArea(this.valueField,
			{
				mode: "convertermode",
				theme: "stochsdtheme oneline",
				lineWrapping: true,
				lineNumbers: false,
				extraKeys: {
					"Esc": () => {
						this.dialogParameters.buttons["Cancel"]();
					},
					"Enter": () => {
						this.dialogParameters.buttons["Apply"]();
					},
					"Shift-Tab": () => {
						this.nameField.focus();
					}
				}
			}
		);
		this.cmValueField.setSize($(this.valueField).width(), $(this.valueField).height());
		// $(this.dialogContent).find(".CodeMirror").css("max-height", "50vh");
		// $(this.dialogContent).find(".CodeMirror").resizable({
		// 	resize: function() {
		// 		this.cmValueField.setSize(null, $(this).height());
		// 	}
		// });
		this.cmValueField.on("keyup", (cm) => {
			this.updateValues(cm.getValue())
			this.updatePlot()
		})
		this.cmValueField.on("inputRead", (cm, event) => {
			if (event.origin == "paste") {
				this.handlePaste(cm, event.text)
			}
		})
		this.nameField = $(this.dialogContent).find(".name-field").get(0);
		this.noteField = $(this.dialogContent).find(".note-field").get(0);
		$(this.nameField).keydown((event) => {
			if (event.key == "Enter") {
				this.applyChanges();
			}
		});
	}
	isValidCellValue(strValue) {
		return !(strValue.trim() === "" || isNaN(strValue))
	}
	/**
	 * Replaces the definition with the pasted points, if any row has two numeric columns.
	 * @param {CodeMirror.Editor} cm
	 * @param {string[]} rows
	 */
	handlePaste(cm, rows) {
		const { points, invalidRows } = this.parseSpreadsheetRows(rows)
		if (points.length >= 1) {
			const columnWidth = Math.max(...points.map(point => point[0].length))
			cm.setValue(points.map(point => `${point[0]},`.padEnd(columnWidth+2, " ")+point[1]).join(";\n"))
			this.updateValues(cm.getValue())
			this.updatePlot()
			if (invalidRows.length >= 1) {
				const maxShown = 10
				const shownRows = invalidRows.slice(0, maxShown).join(", ")
				const moreText = invalidRows.length > maxShown ? ` and ${invalidRows.length - maxShown} more` : ""
				xAlert(`Some pasted rows were skipped, since they are not two numeric columns.<br/><br/>Skipped rows: ${shownRows}${moreText}`)
			}
		}
	}
	/**
	 * Parses rows copied from a spreadsheet program. Columns are always separated by tab,
	 * but numbers are copied as displayed, so they can have decimal comma depending on language.
	 * @param {string[]} rows
	 * @returns {{points: [string, string][], invalidRows: number[]}} invalidRows are 1-based row numbers
	 */
	parseSpreadsheetRows(rows) {
		const cellRows = rows.map(row => row.split("\t").map(cell => cell.trim()))
		// A decimal point in any number means that comma is not the decimal separator, e.g. 1,000
		const hasDecimalPoint = cellRows.flat().some(cell => cell.includes(".") && this.isValidCellValue(cell))
		const decimalCommaRegex = /^[+-]?\d*,\d+([eE][+-]?\d+)?$/
		const points = []
		const invalidRows = []
		cellRows.forEach((cells, index) => {
			if (cells.every(cell => cell === "")) return
			const values = cells.map(cell => !hasDecimalPoint && decimalCommaRegex.test(cell) ? cell.replace(",", ".") : cell)
			if (values.length === 2 && values.every(value => this.isValidCellValue(value))) {
				points.push(values)
				return
			}
			// The first row is allowed to be a header
			const isHeader = index === 0 && cells.every(cell => !/\d/.test(cell) || /^\p{L}/u.test(cell))
			if (!isHeader) invalidRows.push(index + 1)
		})
		return { points, invalidRows }
	}
	open(id, defaultFocusSelector = null) {
		if (jqDialog.blockingDialogOpen) {
			// We can't open a new dialog while one is already open
			return;
		}
		this.primitive = findID(id);
		if (this.primitive == null) {
			alert("Primitive with id " + id + " does not exist");
			return;
		}
		this.show();
		let linkedIn = findLinkedInPrimitives(id);
		if (linkedIn.length === 1) {
			const prim = linkedIn[0]
			const name = getName(prim)
			const color = prim?.getAttribute("Color") ?? "black"
			this.inLinkParagraph.innerHTML = `Ingoing Link: <span style="color: ${color}; font-weight: bold;">[${name}]</span>`;
		} else if (linkedIn.length === 0) {
			this.inLinkParagraph.innerHTML = warningHtml("No Ingoing Link", false);
		} else {
			this.inLinkParagraph.innerHTML = warningHtml("More Then One Ingoing Link", false);
		}

		this.defaultFocusSelector = defaultFocusSelector;

		let oldValue = getValue(this.primitive);
		oldValue = oldValue.replace(/\\n/g, "\n");
		this.updateValues(oldValue)
		this.updatePlot()

		let oldName = getName(this.primitive);
		let oldNameBrackets = makePrimitiveName(oldName);
		const color = this.primitive.getAttribute("Color")
		this.setTitle(`<span style="${color ? `color: ${color};`: ""}">${oldNameBrackets}</span> properties`);

		$(this.nameField).val(oldNameBrackets);
		$(this.nameField).css("color", color);
		this.cmValueField.setValue(oldValue);
		$(this.noteField).val(getNote(this.primitive) ?? "");

		if (this.defaultFocusSelector) {
			let valueFieldDom = $(this.dialogContent).find(this.defaultFocusSelector).get(0);
			valueFieldDom.focus();
		}
	}
	updateValues(str) {
		this.currentValues = str.split("#")[0].split(";").map(row => row.split(",").map(Number))
	}
	updatePlot() {
		const showPlot = Preferences.get("showConverterPlotPreview");
		$(this.dialogContent).find("#converter-plot-div").empty().toggle(showPlot)
		if (!showPlot) return;
		let serieArray = [];
		for (let row of this.currentValues) {
			if (row[0] !== undefined && row[1] !== undefined)
				serieArray.push([Number(row[0]), Number(row[1])]);
		}
		$(this.dialogContent).find("#converter-plot-div").empty()
		if (serieArray.length < 2) {
			$(this.dialogContent).find("#converter-plot-div").html(`
				<div style="padding: 1rem 2rem;">
					<h1>Plot Preview</h1>
					<p style="font-size: 1rem;">Plot Preview will be shown here when at least two points are defined</p>
				</div>
			`);
		} else {
			// TODO: Add before and after series with dashed lines
			const start = serieArray[0][0]
			const end = serieArray.at(-1)[0]
			const xDist = end - start
			const beforeSeries = [
				[start - 0.3 * xDist, serieArray[0][1]],
				serieArray[0]
			]
			const afterSeries = [
				serieArray.at(-1),
				[end + 0.3 * xDist, serieArray.at(-1)[1]]
			]
			const color = this.primitive.getAttribute("Color")
			const beforeAfterSeries = {
				color: color,
				showLine: true,
				showMarker: false,
				linePattern: "dashed",
				shadow: false,
			}
			$.jqplot("converter-plot-div", [serieArray, beforeSeries, afterSeries], {
				series: [
					{
						color: color,
						showLine: true,
						showMarker: true,
						markerOptions: {
							size: 5,
							shadow: false,
							pointLabels: { show: false }
						}
					},
					beforeAfterSeries,
					beforeAfterSeries
				],
				grid: {
					background: "transparent",
					shadow: false
				},
				axesDefaults: {
					labelRenderer: $.jqplot.CanvasAxisLabelRenderer
				},
				axes: {
					xaxis: {
						label: "Input",
						min: start - 0.2 * xDist,
						max: end + 0.2 * xDist,
					},
					yaxis: {
						label: "Output"
					}
				},
				highlighter: {
					show: true,
					sizeAdjust: 1.5
				},
			});
		}
	}
	afterShow() {
		let field = $(this.dialogContent).find(".name-field").get(0);
		let inputLength = field.value.length;
		field.setSelectionRange(0, inputLength);
	}
	makeApply() {
		if (this.primitive) {
			// Handle value
			let value = this.cmValueField.getValue();
			setValue2(this.primitive, value);

			// Handle note
			const note = $(this.noteField).val();
			if (note !== (getNote(this.primitive) ?? "")) {
				setNote(this.primitive, note);
			}

			// handle name
			let oldName = getName(this.primitive);
			let newName = stripBrackets($(this.dialogContent).find(".name-field").val());
			if (oldName != newName) {
				if (isNameFree(newName)) {
					setName(this.primitive, newName);
					changeReferencesToName(this.primitive.id, oldName, newName);
				} else {
					xAlert(`The name <b>${newName}</b> is already a taken name. \nName was not changed.`);
				}
			}
			// Update visual object to add/remove "?" icon 
			let visualObject = Visuals.getOnePointer(this.primitive.id);
			if (visualObject) {
				visualObject.update();
			}
		}
	}
}

