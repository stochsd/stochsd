// Smoke test scenarios. Each scenario starts from a freshly loaded app,
// drives it through code, and returns a JSON object that is compared against a stored snapshot.
// The snapshots do not say the behaviour is correct, only that it has not changed.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// ---- Code snippets that run inside the page ----

// Simulates using a tool that creates a primitive with one click, e.g. stock
const clickTool = (tool, x, y) => `
	ToolBox.setTool("${tool}", mouse.left);
	CurrentTool.leftMouseDown(${x}, ${y});
	CurrentTool.leftMouseUp(${x}, ${y});
	UndoStack.storeState();
`;

// Simulates using a tool that is dragged from one point to another, e.g. flow
const dragTool = (tool, [x1, y1], [x2, y2]) => `
	ToolBox.setTool("${tool}", mouse.left);
	CurrentTool.leftMouseDown(${x1}, ${y1});
	CurrentTool.mouseMove(${x1}, ${y1}, false);
	CurrentTool.mouseMove(${(x1 + x2) / 2}, ${(y1 + y2) / 2}, false);
	CurrentTool.mouseMove(${x2}, ${y2}, false);
	CurrentTool.leftMouseUp(${x2}, ${y2}, false);
	UndoStack.storeState();
`;

const selectOnly = primitiveExpression => `
	Visuals.unselectAll();
	Visuals.get(${primitiveExpression}.id).select();
`;

// Builds a model containing every kind of primitive, using the tools the same way the mouse does
export const buildModel = `
	${clickTool("stock", 200, 200)}
	${clickTool("stock", 500, 200)}
	${clickTool("variable", 200, 400)}
	${clickTool("constant", 350, 400)}
	${clickTool("converter", 500, 400)}
	${dragTool("flow", [220, 200], [480, 200])}
	${dragTool("link", [200, 200], [200, 400])}
	${dragTool("link", [350, 400], [500, 400])}
	${selectOnly(`primitives("Stock")[0]`)}
	${clickTool("ghost", 700, 400)}
	${selectOnly(`primitives("Stock")[0]`)}
	${clickTool("numberbox", 700, 500)}
	${dragTool("text", [50, 600], [200, 650])}
	${dragTool("rectangle", [250, 600], [350, 700])}
	${dragTool("ellipse", [400, 600], [500, 700])}
	${dragTool("line", [550, 600], [650, 700])}
	${dragTool("table", [800, 50], [1100, 250])}
	${dragTool("timeplot", [800, 300], [1100, 500])}
	${dragTool("compareplot", [800, 550], [1100, 750])}
	${dragTool("xyplot", [50, 750], [350, 880])}
	${dragTool("histoplot", [400, 750], [700, 880])}

	const [stock1, stock2] = primitives("Stock");
	setValue2(stock1, "100");
	setValue2(stock2, "0");
	setValue2(primitives("Flow")[0], "5");
	const [auxiliary, parameter] = primitives("Variable");
	setValue2(auxiliary, "2*[Stock1] + T()");
	setValue2(parameter, "3");
	setValue2(primitives("Converter")[0], "0,0;10,20");
	syncAllVisuals();
	UndoStack.storeState();
	Visuals.unselectAll();
`;

const visuals = `
	return {
		onePointers: Visuals.onePointers().map(o => o.id + ":" + o.type).sort(),
		twoPointers: Visuals.twoPointers().map(o => o.id + ":" + o.type).sort(),
		handles: Visuals.handles().map(o => o.id).sort(),
	};
`;

// Everything about each visual that loading a model sets up, one line per visual
const visualDetails = `
	const round = values => values.map(value => Math.round(value * 10) / 10);
	return [...Visuals.all(), ...Visuals.handles()].map(visual => {
		const parts = [visual.id, visual.constructor.name, visual.type, "color=" + visual.color];
		if (visual.isGhost) parts.push("ghost");
		if (visual.name_element) parts.push("name=" + visual.name_element.textContent, "name_pos=" + visual.name_pos,
			"name_at=" + ["x", "y", "text-anchor"].map(a => visual.name_element.getAttribute(a)).join(","));
		if (visual instanceof TwoPointer) {
			parts.push("from=" + round([visual.startX, visual.startY]), "to=" + round([visual.endX, visual.endY]));
		} else {
			parts.push("pos=" + round(visual.getPos()));
		}
		if (visual.dialog?.displayIdList) parts.push("shows=" + visual.dialog.displayIdList.join(","));
		if (visual.getStartAttach) parts.push("attached=" + (visual.getStartAttach()?.id ?? "-") + "," + (visual.getEndAttach()?.id ?? "-"));
		if (visual.type == "flow") parts.push("valve=" + visual.valveIndex + "," + visual.variableSide);
		return parts.join(" | ");
	}).sort();
`;

const primitiveSummary = `
	return primitives().map(p => [getType(p), getName(p), getValue(p), DefinitionError.getMessage(p)].join(" | "));
`;

// XML is split into one tag per line, so snapshot diffs point at the tag that changed
const modelXml = `
	return createModelFileData().replace(/></g, ">\\n<").split("\\n");
`;

const simulate = `
	Simulation.reset();
	Math.resetTestSeed();
	ToolBox.setTool("run", mouse.left);
	const started = Date.now();
	while (Simulation.status !== "stopped" && Date.now() - started < 20000) {
		await new Promise(resolve => setTimeout(resolve, 50));
	}
	// At most 6 decimals without trailing zeros, so tiny floating point differences don't show up in snapshots
	const format = number => {
		if (number == null) return "";
		if (number == 0) return "0";
		if (Math.abs(number) < 1e-6 || 1e6 < Math.abs(number)) return number.toExponential(2);
		return String(parseFloat(number.toFixed(6)));
	};
	const ids = [...SimulationResults.valuesById.keys()];
	const names = ids.map(findID).filter(Boolean).map(getName);
	const csv = [["Time", ...names].join(",")].concat(SimulationResults.getSelectiveIdResults(ids).map(row => row.map(format).join(",")));
	return { status: Simulation.status, csv };
`;

// Opens a model the same way the app does when a file is opened (it reloads the page)
const openModel = (fileName, xml) => `
	UndoStack.resetTo(${JSON.stringify(xml)});
	fileManager.fileName = ${JSON.stringify(fileName)};
	preserveRestart();
`;

// ---- Scenarios ----

export const scenarios = [
	{
		name: "startup",
		async run(page) {
			return {
				visuals: await page.run(visuals),
				tool: await page.run(`return CurrentTool.name`),
				undo: await page.run(`return [UndoStack.undoIndex, UndoStack.undoStates.length]`),
				xml: await page.run(modelXml),
			};
		},
	},
	{
		name: "build-and-simulate",
		async run(page) {
			await page.run(buildModel);
			return {
				visuals: await page.run(visuals),
				primitives: await page.run(primitiveSummary),
				infoBar: await page.run(`
					${selectOnly(`primitives("Stock")[0]`)}
					InfoBar.update();
					return InfoBar.cmInfoDef.getValue();
				`),
				xml: await page.run(modelXml),
				simulation: await page.run(simulate),
			};
		},
	},
	{
		name: "undo-redo-delete",
		async run(page) {
			await page.run(buildModel);
			const count = `return [...Visuals.all(), ...Visuals.handles()].length`;
			const steps = { built: await page.run(count) };
			await page.run(`ToolBox.setTool("undo", mouse.left); ToolBox.setTool("undo", mouse.left);`);
			steps.afterTwoUndos = await page.run(count);
			await page.run(`ToolBox.setTool("redo", mouse.left); ToolBox.setTool("redo", mouse.left);`);
			steps.afterTwoRedos = await page.run(count);
			await page.run(`${selectOnly(`primitives("Stock")[1]`)} ToolBox.setTool("delete", mouse.left);`);
			steps.afterDeletingStock2 = await page.run(count);
			steps.visualsAfterDelete = await page.run(visuals);
			steps.xmlAfterDelete = await page.run(modelXml);
			await page.run(`ToolBox.setTool("undo", mouse.left);`);
			steps.afterUndoDelete = await page.run(count);
			return steps;
		},
	},
	{
		// Uses real mouse and keyboard events, so it goes through the same event handlers as a user
		name: "mouse-and-keyboard",
		async run(page) {
			await page.run(`
				${buildModel}
				// Without a time unit, clicking in the diagram opens the time unit dialog instead
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const toPage = ([x, y]) => [x + offsetX, y + offsetY];
			const selection = () => page.run(`return [...Visuals.all(), ...Visuals.handles()].filter(visual => visual.isSelected()).map(visual => visual.id).sort()`);
			const positionOf = id => page.run(`return (Visuals.get("${id}") ?? Visuals.getHandle("${id}")).getPos()`);
			const flowId = await page.run(`return primitives("Flow")[0].id`);
			const stock2Id = await page.run(`return primitives("Stock")[1].id`);
			const steps = {};

			await page.click(...toPage([500, 200]));
			steps.clickStock2 = await selection();

			await page.drag(toPage([500, 200]), toPage([520, 260]));
			steps.dragStock2 = { position: await positionOf(stock2Id), flowEnd: await positionOf(`${flowId}.endHandle`) };

			await page.click(...toPage([650, 100]));
			steps.clickEmpty = await selection();

			await page.drag(toPage([150, 150]), toPage([560, 450]));
			steps.rubberBandSelect = await selection();

			await page.click(...toPage([650, 100]));
			await page.click(...toPage(await page.run(`return Visuals.get("${flowId}").getValvePos()`)));
			steps.clickFlowValve = await selection();

			const flowEnd = await positionOf(`${flowId}.endHandle`);
			await page.drag(toPage(flowEnd), toPage([600, 350]));
			steps.dragFlowEndAnchor = {
				selection: await selection(),
				flowEnd: await positionOf(`${flowId}.endHandle`),
				endAttach: await page.run(`return Visuals.get("${flowId}").getEndAttach()?.id ?? null`),
			};

			await page.click(...toPage([200, 200]));
			await page.key("ArrowRight", { code: "ArrowRight", keyCode: 39, modifiers: 8 });
			steps.shiftArrowRight = await page.run(`return primitives("Stock").map(s => Visuals.get(s.id).getPos())`);

			await page.key("a", { code: "KeyA", keyCode: 65, modifiers: 2 });
			steps.ctrlA = (await selection()).length;

			await page.click(...toPage([650, 100]));
			await page.click(...toPage([200, 400]));
			await page.key("Delete", { code: "Delete", keyCode: 46 });
			steps.deleteAuxiliary = await page.run(`return primitives().map(getName)`);

			steps.xml = await page.run(modelXml);
			return steps;
		},
	},
	{
		// Tools and actions that work on the current selection
		name: "selection-tools",
		async run(page) {
			await page.run(buildModel);
			const select = primitiveExpression => page.run(`
				Visuals.unselectAll();
				Visuals.get(${primitiveExpression}.id).select();
			`);
			const steps = {};

			await select(`primitives("Stock")[0]`);
			await page.run(`ToolBox.setTool("rotatename", mouse.left); ToolBox.setTool("rotatename", mouse.left);`);
			steps.rotateName = await page.run(`return Visuals.get(primitives("Stock")[0].id).name_pos`);

			await select(`primitives("Flow")[0]`);
			await page.run(`ToolBox.setTool("movevalve", mouse.left);`);
			steps.moveValve = await page.run(`const flow = Visuals.get(primitives("Flow")[0].id); return [flow.valveIndex, flow.variableSide]`);

			await select(`primitives("Link")[0]`);
			await page.run(`
				const link = Visuals.get(primitives("Link")[0].id);
				link.dragHandleTo(link.control1Handle, [300, 500]);
				link.update();
				ToolBox.setTool("straightenlink", mouse.left);
			`);
			steps.straightenLink = await page.run(`const link = Visuals.get(primitives("Link")[0].id); return [link.control1Handle.getPos(), link.control2Handle.getPos()]`);

			await page.run(`
				Visuals.unselectAll();
				Visuals.get(primitives("Stock")[1].id).select();
				Visuals.get(primitives("Variable")[0].id).select();
				Visuals.setSelectionColor("#ff0000");
				UndoStack.storeState();
			`);
			steps.setColor = await page.run(`return primitives().map(p => getName(p) + ": " + p.getAttribute("Color"))`);

			steps.buttonsWithStockSelected = await page.run(`
				Visuals.unselectAll();
				Visuals.get(primitives("Stock")[0].id).select();
				ToolBox.updateButtons();
				return $(".tool-button:disabled").map((i, e) => e.id).get().sort();
			`);
			steps.buttonsWithConstantSelected = await page.run(`
				Visuals.unselectAll();
				Visuals.get(primitives("Variable").find(p => p.getAttribute("isConstant") == "true").id).select();
				ToolBox.updateButtons();
				return $(".tool-button:disabled").map((i, e) => e.id).get().sort();
			`);
			steps.xml = await page.run(modelXml);
			return steps;
		},
	},
	{
		// Selecting by clicking different kinds of visuals with the mouse, with and without shift
		name: "click-select",
		async run(page) {
			await page.run(`
				${buildModel}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const click = (x, y, modifiers = 0) => page.click(x + offsetX, y + offsetY, { modifiers });
			const selection = () => page.run(`return [...Visuals.all(), ...Visuals.handles()].filter(visual => visual.isSelected()).map(visual => visual.id).sort()`);
			const shift = 8;
			const steps = {};

			for (const [name, x, y] of [["table", 950, 150], ["timePlot", 950, 400], ["text", 125, 625], ["rectangle", 250, 650], ["link", 200, 300]]) {
				await click(650, 100);
				await click(x, y);
				steps[name] = await selection();
			}
			await click(650, 100);
			await click(200, 200);
			await click(500, 200, shift);
			steps.shiftClickSecondStock = await selection();
			await click(200, 200, shift);
			steps.shiftClickFirstStockAgain = await selection();
			await click(650, 100);
			steps.clickEmpty = await selection();
			return steps;
		},
	},
	{
		// Drawing a flow with the mouse, right clicking while dragging to add bends
		name: "flow-with-bends",
		async run(page) {
			await page.run(`
				${clickTool("stock", 200, 200)}
				${clickTool("stock", 500, 400)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
				ToolBox.setTool("flow", mouse.left);
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const move = (x, y) => page.mouse("mouseMoved", ...at(x, y));
			const rightClick = async (x, y) => {
				await page.mouse("mousePressed", ...at(x, y), { button: "right" });
				await page.mouse("mouseReleased", ...at(x, y), { button: "right" });
			};

			await move(220, 200);
			await page.mouse("mousePressed", ...at(220, 200));
			await move(215, 200);
			await move(300, 200);
			await move(350, 200);
			await rightClick(350, 200);
			await move(350, 300);
			await move(350, 400);
			await rightClick(350, 400);
			await move(420, 400);
			await move(480, 400);
			await page.mouse("mouseReleased", ...at(480, 400));

			return await page.run(`
				const flow = Visuals.get(primitives("Flow")[0].id);
				return {
					anchors: flow.getHandles().map(anchor => anchor.id + ":" + anchor.getPos().map(Math.round)),
					attached: [flow.getStartAttach()?.id ?? null, flow.getEndAttach()?.id ?? null],
					selected: [...Visuals.all(), ...Visuals.handles()].filter(visual => visual.isSelected()).map(visual => visual.id).sort(),
				};
			`);
		},
	},
	{
		// Right clicking close to the last bend while drawing a flow removes the bend again
		name: "flow-remove-bend",
		async run(page) {
			await page.run(`
				${clickTool("stock", 200, 200)}
				${clickTool("stock", 500, 400)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
				ToolBox.setTool("flow", mouse.left);
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const move = (x, y) => page.mouse("mouseMoved", ...at(x, y));
			const rightClick = async (x, y) => {
				await page.mouse("mousePressed", ...at(x, y), { button: "right" });
				await page.mouse("mouseReleased", ...at(x, y), { button: "right" });
			};
			const anchors = () => page.run(`
				return Visuals.get(primitives("Flow")[0].id).getHandles().map(anchor => anchor.id + ":" + anchor.getPos().map(Math.round));
			`);
			const steps = {};

			await move(220, 200);
			await page.mouse("mousePressed", ...at(220, 200));
			await move(215, 200);
			await move(350, 200);
			await rightClick(350, 200);
			await move(350, 300);
			await rightClick(350, 300);
			await move(420, 300);
			steps.afterBend = await anchors();
			await rightClick(352, 302);
			steps.afterRemovingBend = await anchors();
			steps.anchorVisualsLeft = await page.run(`return Visuals.handles().map(visual => visual.id).filter(id => id.startsWith(primitives("Flow")[0].id + ".")).sort()`);
			steps.anchorElementsLeft = await page.run(`return $("#svgplane [node_id^='" + primitives("Flow")[0].id + ".']").length`);
			await move(480, 400);
			await page.mouse("mouseReleased", ...at(480, 400));
			steps.final = await anchors();
			return steps;
		},
	},
	{
		// While the end of a flow is dragged, a hint in place of its cloud shows what right clicking does: an arrow that
		// splits to both sides where it adds a bend, and near the last bend one that goes straight on, where it removes
		// that bend. The hint goes away when the end is dropped.
		name: "bend-hint",
		async run(page) {
			await page.run(`
				${clickTool("stock", 100, 100)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
				ToolBox.setTool("flow", mouse.left);
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const move = (x, y) => page.mouse("mouseMoved", ...at(x, y));
			const rightClick = async (x, y) => {
				await page.mouse("mousePressed", ...at(x, y), { button: "right" });
				await page.mouse("mouseReleased", ...at(x, y), { button: "right" });
			};
			const state = () => page.run(`
				const hint = document.querySelector("#svgplane .bend-hint");
				return {
					points: Visuals.get(primitives("Flow")[0].id).getHandles().map(anchor => anchor.getPos().map(Math.round).join(",")),
					hint: hint ? {
						action: hint.querySelector(".bend-hint-arrow").getAttribute("data-action"),
						arrow: hint.querySelector(".bend-hint-arrow").getAttribute("transform"),
					} : null,
				};
			`);
			const steps = {};

			await move(100, 100);
			await page.mouse("mousePressed", ...at(100, 100));
			await move(110, 100);
			await move(250, 104);
			steps.onTheLine = await state();
			// A bend added with the mouse on the line leaves the end on the bend, where right clicking again removes it
			await rightClick(250, 104);
			steps.bentOnTheLine = await state();
			await rightClick(250, 104);
			steps.bendRemovedAgain = await state();
			await move(250, 180);
			steps.belowTheStock = await state();
			await rightClick(250, 180);
			await move(252, 182);
			steps.afterRightClick = await state();
			await move(254, 124);
			steps.nearTheLastBend = await state();
			await move(300, 190);
			await page.mouse("mouseReleased", ...at(300, 190));
			steps.dropped = await state();
			return steps;
		},
	},
	{
		// The start of a flow is bent the same way as the end: while it is dragged, right clicking adds a bend where it
		// is, and near the bend next to it removes that bend. The valve stays on the segment it is on.
		name: "bend-hint-start",
		async run(page) {
			await page.run(`
				${clickTool("stock", 400, 200)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
				ToolBox.setTool("flow", mouse.left);
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const move = (x, y) => page.mouse("mouseMoved", ...at(x, y));
			const rightClick = async (x, y) => {
				await page.mouse("mousePressed", ...at(x, y), { button: "right" });
				await page.mouse("mouseReleased", ...at(x, y), { button: "right" });
			};
			const flow = `Visuals.get(primitives("Flow")[0].id)`;
			const state = () => page.run(`
				const flow = ${flow};
				const hint = document.querySelector("#svgplane .bend-hint");
				return {
					points: flow.getHandles().map(anchor => anchor.getPos().map(Math.round).join(",")),
					valveIndex: flow.valveIndex,
					hint: hint ? {
						action: hint.querySelector(".bend-hint-arrow").getAttribute("data-action"),
						arrow: hint.querySelector(".bend-hint-arrow").getAttribute("transform"),
					} : null,
				};
			`);
			const steps = {};

			// A flow from a cloud into the stock
			await move(150, 200);
			await page.mouse("mousePressed", ...at(150, 200));
			await move(160, 200);
			await move(300, 201);
			await move(395, 202);
			await page.mouse("mouseReleased", ...at(395, 202));
			await page.click(...at(...await page.run(`return ${flow}.getValvePos()`)));
			const start = await page.run(`return ${flow}.startHandle.getPos()`);
			await move(...start);
			await page.mouse("mousePressed", ...at(...start));
			await move(start[0] - 5, start[1]);
			await move(200, 205);
			steps.onTheLine = await state();
			await move(200, 300);
			steps.belowTheStock = await state();
			await rightClick(200, 300);
			await move(190, 310);
			steps.afterRightClick = await state();
			await move(196, 214);
			steps.nearTheBend = await state();
			await rightClick(196, 214);
			steps.afterRemovingTheBend = await state();
			await move(150, 202);
			await page.mouse("mouseReleased", ...at(150, 202));
			steps.dropped = await state();
			return steps;
		},
	},
	{
		// The cloud of the end being dragged is hidden, as the bend hint is in its place. Over a stock the hint is hidden
		// too, to show that the end attaches there when dropped.
		// Pressing a cloud grabs the end it is on, which jumps to the mouse, rather than the whole flow.
		name: "flow-cloud-grab",
		async run(page) {
			await page.run(`
				${clickTool("stock", 100, 100)}
				${clickTool("stock", 400, 100)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
				ToolBox.setTool("flow", mouse.left);
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const move = (x, y) => page.mouse("mouseMoved", ...at(x, y));
			const flow = `Visuals.get(primitives("Flow")[0].id)`;
			const state = () => page.run(`
				const flow = ${flow};
				return {
					points: flow.getHandles().map(anchor => anchor.getPos().map(Math.round).join(",")),
					endCloudVisible: flow.endCloud.visible,
					hintVisible: document.querySelector("#svgplane .bend-hint") !== null,
					selected: [...Visuals.all(), ...Visuals.handles()].filter(visual => visual.isSelected()).map(visual => visual.id).sort(),
				};
			`);
			const steps = {};

			await move(100, 100);
			await page.mouse("mousePressed", ...at(100, 100));
			await move(110, 100);
			await move(300, 102);
			steps.drawing = await state();
			await move(400, 102);
			steps.overStock = await state();
			await move(300, 102);
			steps.offStock = await state();
			await page.mouse("mouseReleased", ...at(300, 102));
			steps.drawn = await state();

			// The cloud is right of the end; press it to the right of its middle, away from the end
			const cloud = await page.run(`const r = ${flow}.endCloud.getBoundingClientRect(); return [r.left + r.width * 0.75, r.top + r.height / 2]`);
			await page.mouse("mouseMoved", ...cloud);
			await page.mouse("mousePressed", ...cloud);
			steps.cloudPressed = await state();
			await page.mouse("mouseMoved", cloud[0] + 20, cloud[1] - 10);
			await page.mouse("mouseMoved", cloud[0] + 40, cloud[1] - 20);
			steps.draggedFromTheCloud = await state();
			await page.mouse("mouseReleased", cloud[0] + 40, cloud[1] - 20);
			steps.dropped = await state();

			// With the hint turned off in the preferences, the cloud stays while dragging, except over a stock
			await page.run(`Preferences.set("showFlowHint", false)`);
			const end = await page.run(`return ${flow}.endHandle.getPos()`);
			await move(...end);
			await page.mouse("mousePressed", ...at(...end));
			await move(320, 100);
			await move(300, 102);
			steps.withoutHint = await state();
			await move(400, 102);
			steps.withoutHintOverStock = await state();
			await page.mouse("mouseReleased", ...at(400, 102));
			steps.attachedWithoutHint = await state();
			return steps;
		},
	},
	{
		// With flows routed automatically, turned on in the preferences.
		// The middle segments of a flow sit halfway between the stocks, and follow smoothly when a stock moves.
		// Dragging a corner moves the segments beside it. A middle segment keeps its place in between, also after
		// reloading, until the flow is right clicked. A corner beside a stock moves the end along the stock's side.
		name: "flow-corner-drag",
		async run(page) {
			await page.run(`
				Preferences.set("autoRouteFlows", true);
				${clickTool("stock", 120, 95)}
				${clickTool("stock", 685, 157)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
				ToolBox.setTool("flow", mouse.left);
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const move = (x, y) => page.mouse("mouseMoved", ...at(x, y));
			const drag = async points => {
				await move(...points[0]);
				await page.mouse("mousePressed", ...at(...points[0]));
				for (const point of points.slice(1)) {
					await move(...point);
				}
				await page.mouse("mouseReleased", ...at(...points.at(-1)));
			};
			const flow = `Visuals.get(primitives("Flow")[0].id)`;
			const flowState = () => page.run(`
				const flow = ${flow};
				return {
					points: flow.getHandles().map(anchor => anchor.getPos().map(Math.round).join(",")),
					adjustments: flow.primitive.getAttribute("RouteAdjustments"),
				};
			`);
			const clickValve = async () => page.click(...at(...await page.run(`return ${flow}.getValvePos()`)));
			const steps = {};

			await drag([[125, 95], [130, 95], [300, 95], [600, 230], [690, 170]]);
			steps.drawn = await flowState();

			await drag([[685, 157], [600, 157], [500, 157]]);
			steps.stockMovedLeft = await flowState();

			await clickValve();
			const [x, y] = await page.run(`return ${flow}.handles[2].getPos()`);
			await drag([[x, y], [x - 5, y], [200, y]]);
			steps.cornerDragged = await flowState();

			const [x1, y1] = await page.run(`return ${flow}.handles[1].getPos()`);
			await drag([[x1, y1], [x1, y1 + 5], [x1, y1 + 100]]);
			steps.cornerBesideStockDragged = await flowState();

			await page.click(...at(650, 600));
			await drag([[500, 157], [600, 157], [685, 157]]);
			steps.stockMovedBack = await flowState();

			await page.run(`UndoStack.storeState(); UndoStack.restoreCurrentState()`);
			steps.afterReload = await flowState();

			await clickValve();
			const valve = await page.run(`return ${flow}.getValvePos()`);
			await page.mouse("mousePressed", ...at(...valve), { button: "right" });
			await page.mouse("mouseReleased", ...at(...valve), { button: "right" });
			steps.rightClicked = await flowState();
			return steps;
		},
	},
	{
		// Flows from a stock get a bend when needed	{
		// With flows routed automatically, turned on in the preferences.
		// Flows get a bend when needed, and go straight again when their end is brought back in line
		name: "flow-auto-bend",
		async run(page) {
			await page.run(`
				Preferences.set("autoRouteFlows", true);
				${clickTool("stock", 200, 200)}
				${clickTool("stock", 500, 210)}
				${clickTool("stock", 200, 400)}
				${clickTool("stock", 500, 550)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const move = (x, y) => page.mouse("mouseMoved", ...at(x, y));
			const drag = async points => {
				await move(...points[0]);
				await page.mouse("mousePressed", ...at(...points[0]));
				for (const point of points.slice(1)) {
					await move(...point);
				}
				await page.mouse("mouseReleased", ...at(...points.at(-1)));
			};
			const flowState = index => page.run(`
				const flow = Visuals.get(primitives("Flow")[${index}].id);
				return {
					anchors: flow.getHandles().map(anchor => anchor.id + ":" + anchor.getPos().map(Math.round)),
					attached: [flow.getStartAttach()?.id ?? null, flow.getEndAttach()?.id ?? null],
				};
			`);
			const steps = {};

			// Beside the stock: straight
			await page.run(`ToolBox.setTool("flow", mouse.left);`);
			await drag([[220, 200], [215, 200], [300, 205], [480, 210]]);
			steps.straightBetweenStocks = await flowState(0);

			// Moving a stock away from in line with the other gives the flow a bend, moving it back removes it
			await drag([[510, 210], [510, 250], [510, 330]]);
			steps.stockMovedDown = await flowState(0);
			await drag([[510, 330], [510, 250], [510, 215]]);
			steps.stockMovedBack = await flowState(0);

			// Diagonal from the stock: one bend
			await page.run(`ToolBox.setTool("flow", mouse.left);`);
			await drag([[220, 400], [215, 400], [300, 450], [480, 550]]);
			steps.bentBetweenStocks = await flowState(1);

			// Dragging the end back beside the stock keeps it leaving through the bottom, the side the mouse left through
			await page.run(`ToolBox.setTool("flow", mouse.left);`);
			await drag([[200, 410], [200, 412], [200, 430], [300, 500], [300, 405]]);
			steps.endDraggedBack = await flowState(2);

			// Between clouds too
			await page.run(`ToolBox.setTool("flow", mouse.left);`);
			await drag([[650, 100], [660, 100], [850, 100], [850, 250]]);
			steps.cloudFlowWithBend = await flowState(3);
			// Selects the flow by its valve, so its handles can be dragged
			await page.click(...at(...await page.run(`return Visuals.get(primitives("Flow")[3].id).getValvePos()`)));
			await drag([[850, 250], [850, 200], [900, 104]]);
			steps.endBroughtInLine = await flowState(3);
			return steps;
		},
	},
	{
		// With flows routed automatically, turned on in the preferences.
		// A flow dragged into a stock enters through the side whose triangle, between the stock's diagonals,
		// is under the mouse. Moving the stock keeps that side, also after reloading. Segments moved by hand are kept.
		name: "flow-into-stock-side",
		async run(page) {
			await page.run(`
				Preferences.set("autoRouteFlows", true);
				${clickTool("stock", 100, 100)}
				${clickTool("stock", 400, 250)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const move = (x, y) => page.mouse("mouseMoved", ...at(x, y));
			const drag = async points => {
				await move(...points[0]);
				await page.mouse("mousePressed", ...at(...points[0]));
				for (const point of points.slice(1)) {
					await move(...point);
				}
				await page.mouse("mouseReleased", ...at(...points.at(-1)));
			};
			const flowState = index => page.run(`
				const flow = Visuals.get(primitives("Flow")[${index}].id);
				return {
					points: flow.getHandles().map(anchor => anchor.getPos().map(Math.round).join(",")),
					attached: [flow.getStartAttach()?.id ?? null, flow.getEndAttach()?.id ?? null],
					valveIndex: flow.valveIndex,
				};
			`);
			const steps = {};

			const triangles = { top: [400, 236], left: [380, 250], bottom: [400, 264], right: [420, 250] };
			for (const [side, point] of Object.entries(triangles)) {
				await page.run(`ToolBox.setTool("flow", mouse.left);`);
				await drag([[110, 100], [115, 100], [250, 150], point]);
				steps[side] = await flowState(Object.keys(steps).length);
			}

			await drag([[400, 250], [450, 300], [500, 350]]);
			steps.stockMoved = await Promise.all([0, 1, 2, 3].map(flowState));

			await page.run(`ToolBox.setTool("flow", mouse.left);`);
			await drag([[100, 110], [100, 115], [100, 200], [300, 200], [480, 350]]);
			steps.leftThroughBottom = await flowState(4);

			await page.run(`UndoStack.storeState(); UndoStack.restoreCurrentState()`);
			await drag([[500, 350], [450, 300], [400, 250]]);
			steps.stockMovedBackAfterReload = await Promise.all([0, 1, 2, 3, 4].map(flowState));

			// The flow leaves through the side the mouse leaves the stock through, also when it is not the closest one
			await page.run(`ToolBox.setTool("flow", mouse.left);`);
			await drag([[100, 95], [100, 90], [100, 60], [200, 60], [400, 264]]);
			steps.leftThroughTop = await flowState(5);

			// A segment moved by dragging a corner keeps its place when a stock moves, and when an end is dragged
			const flow5 = `Visuals.get(primitives("Flow")[5].id)`;
			await page.click(...at(...await page.run(`return ${flow5}.getValvePos()`)));
			const corner = await page.run(`return ${flow5}.handles[1].getPos()`);
			await drag([corner, [corner[0], corner[1] - 5], [corner[0], corner[1] - 15]]);
			steps.cornerDragged = await flowState(5);
			await page.click(...at(650, 600));
			await drag([[400, 250], [400, 260], [400, 270]]);
			steps.stockMovedWithDraggedSegment = await flowState(5);
			await page.click(...at(...await page.run(`return ${flow5}.getValvePos()`)));
			const end = await page.run(`return ${flow5}.endHandle.getPos()`);
			await drag([end, [end[0], end[1] - 5], [380, 270]]);
			steps.endDraggedAfterSegmentDragged = await flowState(5);
			return steps;
		},
	},
	{
		// Deleting a stock that has a ghost, a flow starting in it, a link and a numberbox showing it
		name: "delete-stock-with-ghost",
		async run(page) {
			await page.run(buildModel);
			const flowId = await page.run(`return primitives("Flow")[0].id`);
			await page.run(`
				${selectOnly(`primitives("Stock")[0]`)}
				ToolBox.setTool("delete", mouse.left);
			`);
			return {
				primitives: await page.run(primitiveSummary),
				visuals: await page.run(visuals),
				flowAttached: await page.run(`const flow = Visuals.get("${flowId}"); return [flow.getStartAttach()?.id ?? null, flow.getEndAttach()?.id ?? null]`),
				xml: await page.run(modelXml),
			};
		},
	},
	{
		// A ghost of a flow is only the flow's circle with the valve. It follows the flow's color,
		// is not moved by the move valve tool, survives reloading and is deleted with the flow
		name: "flow-ghost",
		async run(page) {
			await page.run(`
				${buildModel}
				${selectOnly(`primitives("Flow")[0]`)}
				${clickTool("ghost", 700, 600)}
			`);
			const ghostDetails = `
				const ghost = Visuals.onePointers().find(visual => visual.isGhost && visual.type == "flow");
				return ghost && [ghost.constructor.name, ghost.color, ghost.getPos(), ghost.name_element.textContent, ghost.group.parentNode === SVG.flowLayer];
			`;
			const steps = {};
			steps.created = await page.run(ghostDetails);
			steps.ghostButtonDisabled = await page.run(`${selectOnly(`primitives("Flow")[0]`)} ToolBox.updateButtons(); return $("#btn_ghost").prop("disabled")`);
			await page.run(`
				${selectOnly(`primitives("Flow")[0]`)}
				Visuals.setSelectionColor("red");
			`);
			steps.afterColor = await page.run(ghostDetails);
			// Setting the color with the ghost selected colors the original, including its icons since it is not selected
			steps.flowIconColorAfterGhostColor = await page.run(`
				const ghost = Visuals.onePointers().find(visual => visual.isGhost && visual.type == "flow");
				${selectOnly("ghost")}
				Visuals.setSelectionColor("green");
				return Visuals.get(primitives("Flow")[0].id).icons.elements["dice"].getAttribute("fill");
			`);
			await page.run(`${selectOnly(`primitives("Flow")[0]`)} Visuals.setSelectionColor("red");`);
			// Changing the flow's definition updates the icons of the ghost, as the definition editor does it
			const ghostIconsAfterDefinition = definition => `
				const flow = primitives("Flow")[0];
				setValue2(flow, ${JSON.stringify(definition)});
				Visuals.get(flow.id).update();
				const ghost = Visuals.onePointers().find(visual => visual.isGhost && visual.type == "flow");
				return ["dice", "questionmark"].map(icon => icon + "=" + ghost.icons.elements[icon].getAttribute("visibility"));
			`;
			steps.iconsRandom = await page.run(ghostIconsAfterDefinition("Rand()"));
			steps.iconsError = await page.run(ghostIconsAfterDefinition("[NoSuchPrimitive]"));
			steps.iconsFixed = await page.run(ghostIconsAfterDefinition("5"));
			steps.moveValveWithGhostSelected = await page.run(`
				const ghost = Visuals.onePointers().find(visual => visual.isGhost && visual.type == "flow");
				${selectOnly("ghost")}
				ToolBox.updateButtons();
				const disabled = $("#btn_movevalve").prop("disabled");
				ToolBox.setTool("movevalve", mouse.left);
				return disabled;
			`);
			await page.run(`UndoStack.storeState(); UndoStack.restoreCurrentState()`);
			steps.afterReload = await page.run(ghostDetails);
			await page.run(`
				${selectOnly(`primitives("Flow")[0]`)}
				ToolBox.setTool("delete", mouse.left);
			`);
			steps.ghostsAfterDeletingFlow = await page.run(`return primitives("Ghost").map(getName)`);
			return steps;
		},
	},
	{
		// Resetting the simulation clears the plots, and resizing a plot afterwards does not bring back the old graph
		name: "reset-then-resize-plots",
		async run(page) {
			await page.run(`
				${buildModel}
				const [first, second] = primitives("Stock").map(stock => stock.id);
				for (const [type, ids] of [["TimePlot", [first]], ["XyPlot", [first, second]], ["HistoPlot", [first]]]) {
					const display = primitives(type)[0];
					display.setAttribute("Primitives", ids.join(","));
					Visuals.get(display.id).render();
				}
			`);
			await page.run(simulate);
			// Whether each plot draws a graph, after the delayed updateChart has run
			const drawsGraph = `
				await new Promise(resolve => setTimeout(resolve, 500));
				return ["TimePlot", "XyPlot", "HistoPlot"].map(type => {
					const plot = Visuals.get(primitives(type)[0].id);
					return type + "=" + ($(plot.chartDiv).find(".jqplot-series-canvas").length > 0);
				});
			`;
			const steps = {};
			steps.afterRun = await page.run(drawsGraph);
			await page.run(`ToolBox.setTool("reset", mouse.left);`);
			steps.afterReset = await page.run(drawsGraph);
			await page.run(`
				for (const type of ["TimePlot", "XyPlot", "HistoPlot"]) {
					const plot = Visuals.get(primitives(type)[0].id);
					const [x, y] = plot.endHandle.getPos();
					plot.endHandle.setPos([x + 40, y + 30]);
					plot.update();
				}
			`);
			steps.afterResize = await page.run(drawsGraph);
			return steps;
		},
	},
	{
		// A link that is not attached in both ends is deleted when the mouse is released
		name: "unattached-link",
		async run(page) {
			await page.run(`
				${clickTool("stock", 200, 200)}
				${clickTool("variable", 400, 200)}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const at = (x, y) => [x + offsetX, y + offsetY];
			const count = () => page.run(`return { links: primitives("Link").length, visuals: [...Visuals.all(), ...Visuals.handles()].map(visual => visual.id).sort() }`);
			const steps = {};

			await page.run(`ToolBox.setTool("link", mouse.left);`);
			await page.drag(at(200, 200), at(300, 350));
			steps.linkToNothing = await count();

			await page.run(`ToolBox.setTool("link", mouse.left);`);
			await page.drag(at(200, 200), at(400, 200));
			steps.linkToVariable = await count();
			return steps;
		},
	},
	{
		// Renaming updates the plots and tables showing the renamed primitive
		name: "rename",
		async run(page) {
			await page.run(buildModel);
			await page.run(`
				const stock = primitives("Stock")[0];
				for (const display of primitives().filter(p => ["Table", "TimePlot"].includes(getType(p)))) {
					display.setAttribute("Primitives", stock.id);
					Visuals.get(display.id).render();
				}
				setName(stock, "Population");
			`);
			await new Promise(resolve => setTimeout(resolve, 500));
			return {
				primitives: await page.run(primitiveSummary),
				tableHeader: await page.run(`return $(Visuals.get(primitives("Table")[0].id).htmlElement).find("th").map((i, e) => e.textContent.trim()).get()`),
				xml: await page.run(modelXml),
			};
		},
	},
	{
		// A link into a flow that was drawn after the flow. Undo and delete used to crash,
		// since removing the link updated the flow after the flow had been removed
		name: "link-to-flow",
		async run(page) {
			await page.run(`
				${buildModel}
				${dragTool("link", [350, 400], [350, 205])}
			`);
			const steps = {};
			steps.linkEnds = await page.run(`const link = primitives("Link").at(-1); return [getName(link.source), getName(link.target)]`);
			await page.run(`UndoStack.restoreCurrentState()`);
			steps.afterUndoReload = await page.run(visuals);
			await page.run(`
				Visuals.unselectAll();
				Visuals.get(primitives("Flow")[0].id).select();
				ToolBox.setTool("delete", mouse.left);
			`);
			steps.afterDeletingFlow = await page.run(primitiveSummary);
			steps.crashDialogs = await page.run(`return $(".ui-dialog-title:visible").filter((i, e) => e.textContent.includes("Crash")).length`);
			return steps;
		},
	},
	{
		// Copying and pasting with Ctrl+C and Ctrl+V. The pasted primitives refer to each other instead of the copied ones,
		// and the model is the same after undo and redo, which reloads it from XML
		name: "copy-paste",
		async run(page) {
			await page.run(`
				${buildModel}
				setTimeUnits("Year");
				$(".ui-dialog-content").each(function () { try { $(this).dialog("close"); } catch (e) { } });
				const timePlot = primitives("TimePlot")[0];
				setDisplayIdsForTimePlot(timePlot, [stock1.id, stock2.id], ["L", "R"]);
				// Recreates the visual so it shows the stocks
				Visuals.get(timePlot.id).remove();
				syncAllVisuals();
				UndoStack.storeState();
			`);
			const [offsetX, offsetY] = await page.run(`const o = $(SVG.svgElement).offset(); return [o.left, o.top];`);
			const ctrl = key => page.key(key, { code: "Key" + key.toUpperCase(), keyCode: key.toUpperCase().charCodeAt(0), modifiers: 2 });
			const newPrimitives = `
				return primitives().filter(p => Number(p.id) > 62).map(p => {
					const parts = [p.id, getType(p), getName(p)];
					if (["Flow", "Link"].includes(getType(p))) parts.push((p.source?.id ?? "-") + "->" + (p.target?.id ?? "-"));
					for (const attribute of ["Source", "Target", "Primitives", "Sides", "FlowRate", "Equation"]) {
						if (p.getAttribute(attribute)) parts.push(attribute + "=" + p.getAttribute(attribute));
					}
					return parts.join(" | ");
				});
			`;
			const steps = {};

			// Stock1, Stock2, Flow1, Auxiliary1, Link1, the ghost, the numberbox and the time plot
			await page.run(`
				Visuals.unselectAll();
				for (const type of ["Stock", "Flow", "Variable", "Link", "Ghost", "Numberbox", "TimePlot"]) {
					primitives(type).forEach(p => Visuals.get(p.id).select());
				}
			`);
			await ctrl("c");
			await page.mouse("mouseMoved", 450 + offsetX, 500 + offsetY);
			await ctrl("v");
			steps.pasted = await page.run(newPrimitives);
			steps.selected = await page.run(`return [...Visuals.all(), ...Visuals.handles()].filter(visual => visual.isSelected()).map(visual => visual.id).sort()`);
			steps.positions = await page.run(`return primitives("Stock").map(p => getName(p) + " " + Visuals.get(p.id).getPos())`);

			const details = await page.run(visualDetails);
			await page.run(`UndoStack.undo()`);
			steps.afterUndo = await page.run(newPrimitives);
			await page.run(`UndoStack.redo()`);
			steps.sameAfterRedo = JSON.stringify(await page.run(visualDetails)) == JSON.stringify(details);

			// Pasting again without moving the mouse puts the copies a bit further down
			await ctrl("v");
			steps.pastedAgain = await page.run(`return primitives("Stock").map(p => getName(p) + " " + Visuals.get(p.id).getPos())`);

			// In a text field Ctrl+V pastes text, not primitives
			await page.run(`$("body").append('<input id="copy-paste-input">'); $("#copy-paste-input").focus();`);
			const count = await page.run(`return primitives().length`);
			await ctrl("v");
			steps.pastedInTextField = await page.run(`return primitives().length`) - count;
			await page.run(`$("#copy-paste-input").remove()`);

			steps.simulation = await page.run(simulate);
			return steps;
		},
	},
	{
		name: "dialogs",
		async run(page) {
			await page.run(buildModel);
			return await page.run(`
				const closeAll = () => $(".ui-dialog-content").each(function () {
					try { $(this).dialog("close"); } catch (e) { }
				});
				const opened = [];
				const visibleTitle = () => $(".ui-dialog:visible .ui-dialog-title").map((i, e) => e.textContent).get().join(", ");

				for (const visual of Visuals.onePointers().concat(Visuals.twoPointers())) {
					if (visual.dialog?.show) {
						visual.dialog.show();
						opened.push(visual.type + " -> " + visibleTitle());
						closeAll();
					}
				}
				for (const primitive of primitives().filter(p => ["Stock", "Variable", "Flow", "Converter"].includes(getType(p)))) {
					openPrimitiveDialog(primitive.id);
					opened.push(getName(primitive) + " -> " + visibleTitle());
					closeAll();
				}
				const globalDialogs = { preferencesDialog, simulationSettings, timeUnitDialog, macroDialog, equationList, aboutDialog, licenseDialog, thirdPartyLicensesDialog, fullPotentialCssDialog };
				for (const [name, dialog] of Object.entries(globalDialogs)) {
					dialog.show();
					opened.push(name + " -> " + visibleTitle());
					closeAll();
				}
				return opened;
			`);
		},
	},
];

// Every model file in models/ is opened, re-saved and simulated
const modelsDir = new URL("./models/", import.meta.url).pathname;
for (const fileName of readdirSync(modelsDir).filter(f => !f.startsWith(".")).sort()) {
	scenarios.push({
		name: `model-${fileName}`,
		async run(page) {
			const xml = readFileSync(join(modelsDir, fileName), "utf8");
			await page.runAndWaitForReload(openModel(fileName, xml));
			return {
				visuals: await page.run(visualDetails),
				primitives: await page.run(primitiveSummary),
				resavedXml: await page.run(modelXml),
				simulation: await page.run(simulate),
			};
		},
	});
}
