// @ts-check
/** @typedef {"left" | "right" | "top" | "bottom"} Side */
/** @typedef {{ minX: number, maxX: number, minY: number, maxY: number }} Rect */

class OrthogonalPath {

    /** @param {Point[]} points  */
    constructor(points) {
        /** @type {Point[]} */   
        this.points = points
        /** @type {"horizontal" | "vertical"} */
        this.firstAxis
        this.fitFirstAxisToPoints()
    }

    /** Sets firstAxis from the direction of the first segment, e.g. after loading saved points. */
    fitFirstAxisToPoints() {
        const [[x0, y0], [x1, y1]] = this.points;
        this.firstAxis = Math.abs(x1 - x0) >= Math.abs(y1 - y0) ? "horizontal" : "vertical";
    }

    /**
     * Segment i goes from points[i] to points[i + 1]. Axes alternate, starting with firstAxis.
     * @param {number} segmentIndex
     * @returns {"horizontal" | "vertical"}
     */
    segmentAxis(segmentIndex) {
        const isSameAsFirst = segmentIndex % 2 === 0;
        if (isSameAsFirst) {
            return this.firstAxis;
        }
        return this.firstAxis === "horizontal" ? "vertical" : "horizontal";
    }

    /**
     * Moves a point and slides its neighbors along so every segment stays horizontal or vertical.
     * Neighbors only move along their other segment, so points further away are never affected.
     * @param {number} index
     * @param {Point} pos
     */
    movePoint(index, [x, y]) {
        if (this.points.length === 2) {
            // A straight path has no bends depending on its axis, so it follows the drag direction
            const [otherX, otherY] = this.points[1 - index];
            this.firstAxis = Math.abs(x - otherX) >= Math.abs(y - otherY) ? "horizontal" : "vertical";
        }
        const neighbors = [
            { neighborIndex: index - 1, segmentIndex: index - 1 },
            { neighborIndex: index + 1, segmentIndex: index },
        ];
        for (const { neighborIndex, segmentIndex } of neighbors) {
            const neighbor = this.points[neighborIndex];
            if (!neighbor) {
                continue;
            }
            if (this.segmentAxis(segmentIndex) === "horizontal") {
                neighbor[1] = y;
            } else {
                neighbor[0] = x;
            }
        }
        this.points[index] = [x, y];
    }

    /** @param {Point} point  */
    addBend(point) {
        this.points.splice(-1, 0, point)
    }
    removeLastBend() {
        if (this.points.length <= 2) return;
        
        this.points.splice(-2, 1)
    }

    /**
     * Removes bends where a segment has become shorter than minLength, e.g. when a bend is pulled back in line.
     * An inner segment is removed together with both its ends, so its neighbors merge into one segment.
     * The points around the removed ones are brought in line by nudging one of them,
     * the one on the side of the moving point, so the other side stays put.
     * @param {number} minLength
     * @param {number} [movingIndex] index of the point being dragged, if any
     */
    removeShortSegments(minLength, movingIndex = -1) {
        const moving = this.points[movingIndex];
        let segmentIndex = this.#shortSegmentIndex(minLength);
        while (segmentIndex !== -1) {
            const isFirst = segmentIndex === 0;
            const isLast = segmentIndex === this.points.length - 2;
            // The segment at an end is removed by its bend alone, merging it into the next segment
            const lower = isFirst ? 0 : segmentIndex - 1;
            const removeCount = isFirst || isLast ? 1 : 2;
            const upper = lower + removeCount + 1;
            const mergedAxis = this.segmentAxis(isFirst ? 1 : lower);

            const movingNow = this.points.indexOf(moving);
            const nudgeLower = movingNow !== -1 && movingNow <= lower;
            const [nudged, reference] = nudgeLower ? [lower, upper] : [upper, lower];
            const coordinate = mergedAxis === "horizontal" ? 1 : 0;
            this.points[nudged][coordinate] = this.points[reference][coordinate];

            this.points.splice(lower + 1, removeCount);
            if (isFirst) {
                this.firstAxis = mergedAxis;
            }
            segmentIndex = this.#shortSegmentIndex(minLength);
        }
    }

    /**
     * @param {number} minLength
     * @returns {number} index of the first segment shorter than minLength, or -1. A straight path has none.
     */
    #shortSegmentIndex(minLength) {
        if (this.points.length <= 2) return -1;
        for (let i = 0; i < this.points.length - 1; i++) {
            const [[x0, y0], [x1, y1]] = [this.points[i], this.points[i + 1]];
            if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < minLength) {
                return i;
            }
        }
        return -1;
    }

    /**
     * @param {number} diffX
     * @param {number} diffY
     */
    translate(diffX, diffY) {
        this.points = this.points.map(([x, y]) => [x + diffX, y + diffY]);
    }

    /** @type {Record<Side, Point>} */
    static #outward = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
    static #bendCost = 40;

    /**
     * The side of rect whose triangle, between the rect's diagonals, holds point.
     * @param {Rect} rect
     * @param {Point} point
     * @returns {Side}
     */
    static sideAt({ minX, maxX, minY, maxY }, [x, y]) {
        const dx = (x - (minX + maxX) / 2) / (maxX - minX);
        const dy = (y - (minY + maxY) / 2) / (maxY - minY);
        if (Math.abs(dx) > Math.abs(dy)) {
            return dx < 0 ? "left" : "right";
        }
        return dy < 0 ? "top" : "bottom";
    }

    /**
     * The side that a line from inside rect to outside it crosses.
     * @param {Rect} rect
     * @param {Point} inside
     * @param {Point} outside
     * @returns {Side}
     */
    static sideCrossed({ minX, maxX, minY, maxY }, [x0, y0], [x1, y1]) {
        const [dx, dy] = [x1 - x0, y1 - y0];
        // How far along the line it reaches the left or right side, and the top or bottom side
        const tX = dx === 0 ? Infinity : ((dx > 0 ? maxX : minX) - x0) / dx;
        const tY = dy === 0 ? Infinity : ((dy > 0 ? maxY : minY) - y0) / dy;
        if (tX < tY) {
            return dx > 0 ? "right" : "left";
        }
        return dy > 0 ? "bottom" : "top";
    }

    /**
     * The side a path leaves through, when its first segment travels in direction [dx, dy].
     * @param {Point} direction
     * @returns {Side}
     */
    static sideLeftMoving([dx, dy]) {
        if (Math.abs(dx) >= Math.abs(dy)) {
            return dx > 0 ? "right" : "left";
        }
        return dy > 0 ? "bottom" : "top";
    }

    /**
     * The side a path enters through, when its last segment travels in direction [dx, dy].
     * @param {Point} direction
     * @returns {Side}
     */
    static sideEnteredMoving([dx, dy]) {
        if (Math.abs(dx) >= Math.abs(dy)) {
            return dx > 0 ? "left" : "right";
        }
        return dy > 0 ? "top" : "bottom";
    }

    /**
     * The cheapest route from fromSide of from, to one of toSides of to. It is straight when the sides face each other,
     * and otherwise leaves and enters at the middle of the sides and bends margin away from the rects.
     * @param {Rect} from
     * @param {Side} fromSide
     * @param {Rect} to - may be a point, a rect without size
     * @param {Side[]} toSides
     * @param {number} margin
     * @returns {Point[] | null} null if there is no route, e.g. when the rects overlap
     */
    static route(from, fromSide, to, toSides, margin) {
        const routes = toSides
            .map(toSide => this.#straightRoute(from, fromSide, to, toSide) ?? this.#gridRoute(from, fromSide, to, toSide, margin))
            .filter(route => route !== null);
        const cost = (/** @type {Point[]} */ route) => this.#length(route) + this.#bendCost * (route.length - 2);
        routes.sort((a, b) => cost(a) - cost(b));
        return routes[0] ?? null;
    }

    /**
     * @param {Rect} rect
     * @param {0 | 1} dim 0 for x, 1 for y
     * @returns {[number, number]}
     */
    static #range(rect, dim) {
        return dim === 0 ? [rect.minX, rect.maxX] : [rect.minY, rect.maxY];
    }

    /**
     * @param {Rect} rect
     * @param {Side} side
     * @returns {Point}
     */
    static #sideCenter(rect, side) {
        const [dx, dy] = this.#outward[side];
        const [minX, maxX] = this.#range(rect, 0);
        const [minY, maxY] = this.#range(rect, 1);
        return [
            dx === 0 ? (minX + maxX) / 2 : dx < 0 ? minX : maxX,
            dy === 0 ? (minY + maxY) / 2 : dy < 0 ? minY : maxY,
        ];
    }

    /**
     * A straight route, if the sides face each other and overlap. It goes through the middle of the side of to
     * if it can, else the middle of the side of from, else the middle of the overlap.
     * @param {Rect} from @param {Side} fromSide @param {Rect} to @param {Side} toSide
     * @returns {Point[] | null}
     */
    static #straightRoute(from, fromSide, to, toSide) {
        const [dx, dy] = this.#outward[fromSide];
        const [toDx, toDy] = this.#outward[toSide];
        if (dx !== -toDx || dy !== -toDy) {
            return null;
        }
        const along = dx !== 0 ? 0 : 1;
        const across = 1 - along;
        const sign = dx + dy;
        const fromEdge = this.#sideCenter(from, fromSide)[along];
        const toEdge = this.#sideCenter(to, toSide)[along];
        if ((toEdge - fromEdge) * sign <= 0) {
            return null;
        }
        const [fromLow, fromHigh] = this.#range(from, across);
        const [toLow, toHigh] = this.#range(to, across);
        const low = Math.max(fromLow, toLow);
        const high = Math.min(fromHigh, toHigh);
        if (low > high) {
            return null;
        }
        const middles = [(toLow + toHigh) / 2, (fromLow + fromHigh) / 2];
        const crossing = middles.find(middle => low <= middle && middle <= high) ?? (low + high) / 2;
        /** @type {(a: number) => Point} */
        const point = a => along === 0 ? [a, crossing] : [crossing, a];
        return [point(fromEdge), point(toEdge)];
    }

    /**
     * Searches the cheapest route along a grid of lines through the side middles, margin outside the rects
     * and halfway between them. Segments keep margin away from the rects, except the first and the last,
     * which go straight out of from and into to.
     * @param {Rect} from @param {Side} fromSide @param {Rect} to @param {Side} toSide @param {number} margin
     * @returns {Point[] | null}
     */
    static #gridRoute(from, fromSide, to, toSide, margin) {
        const start = this.#sideCenter(from, fromSide);
        const end = this.#sideCenter(to, toSide);
        /** @type {Point[]} */
        const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const [outX, outY] = this.#outward[fromSide];
        const [inX, inY] = this.#outward[toSide];
        const startDirection = directions.findIndex(([dx, dy]) => dx === outX && dy === outY);
        const endDirection = directions.findIndex(([dx, dy]) => dx === -inX && dy === -inY);

        /** Grid lines in one dimension, and those hugging a rect, which are avoided when a line between is as good */
        const gridLines = (/** @type {0 | 1} */ dim) => {
            const [fromLow, fromHigh] = this.#range(from, dim);
            const [toLow, toHigh] = this.#range(to, dim);
            const hugging = [fromLow - margin, fromHigh + margin, toLow - margin, toHigh + margin];
            const lines = [start[dim], end[dim], ...hugging];
            if (fromHigh < toLow) lines.push((fromHigh + toLow) / 2);
            if (toHigh < fromLow) lines.push((toHigh + fromLow) / 2);
            return { lines: [...new Set(lines)].sort((a, b) => a - b), hugging: new Set(hugging) };
        };
        const grid = [gridLines(0), gridLines(1)];
        const startIndex = [grid[0].lines.indexOf(start[0]), grid[1].lines.indexOf(start[1])];
        const endIndex = [grid[0].lines.indexOf(end[0]), grid[1].lines.indexOf(end[1])];
        const pointAt = (/** @type {number[]} */ [i, j]) => /** @type {Point} */([grid[0].lines[i], grid[1].lines[j]]);

        /** @type {(rect: Rect, p: Point, q: Point, clearance: number) => boolean} */
        const crosses = (rect, [x0, y0], [x1, y1], clearance) =>
            Math.max(x0, x1) > rect.minX - clearance && Math.min(x0, x1) < rect.maxX + clearance &&
            Math.max(y0, y1) > rect.minY - clearance && Math.min(y0, y1) < rect.maxY + clearance;

        /** @typedef {{ index: number[], direction: number, cost: number, previous: Node | null, isFirstStretch: boolean }} Node */
        /** @type {Node[]} */
        const open = [{ index: startIndex, direction: startDirection, cost: 0, previous: null, isFirstStretch: true }];
        const done = new Set();
        while (open.length > 0) {
            open.sort((a, b) => a.cost - b.cost);
            const node = /** @type {Node} */ (open.shift());
            const isEnd = node.index[0] === endIndex[0] && node.index[1] === endIndex[1];
            if (isEnd && node.direction === endDirection) {
                return this.#nodePoints(node, pointAt);
            }
            const key = `${node.index},${node.direction}`;
            if (done.has(key)) continue;
            done.add(key);
            const isStart = node.previous === null;
            directions.forEach(([dx, dy], direction) => {
                const [currentX, currentY] = directions[node.direction];
                const isReverse = dx === -currentX && dy === -currentY;
                if (isReverse || (isStart && direction !== node.direction)) return;
                const index = [node.index[0] + dx, node.index[1] + dy];
                if (index[0] < 0 || index[0] >= grid[0].lines.length || index[1] < 0 || index[1] >= grid[1].lines.length) return;
                const p = pointAt(node.index);
                const q = pointAt(index);
                // The first stretch goes straight out of from, and the last straight into to, so they need no clearance
                // from them. The last may pass close by from, so there is a route also when to is right next to it.
                const isFirstStretch = node.isFirstStretch && direction === startDirection;
                const [endX, endY] = directions[endDirection];
                const isTowardsEnd = (end[0] - q[0]) * endX + (end[1] - q[1]) * endY >= 0;
                const isOnEndLine = dx !== 0 ? q[1] === end[1] : q[0] === end[0];
                const isLastStretch = direction === endDirection && isOnEndLine && isTowardsEnd;
                const fromBlocked = isFirstStretch ? false : crosses(from, p, q, isLastStretch ? 0 : margin);
                const toBlocked = isLastStretch ? false : crosses(to, p, q, margin);
                if (fromBlocked || toBlocked) return;
                const length = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]);
                const isHugging = dx !== 0 ? grid[1].hugging.has(p[1]) : grid[0].hugging.has(p[0]);
                const cost = node.cost + length * (isHugging ? 1.02 : 1) + (direction === node.direction ? 0 : this.#bendCost);
                open.push({ index, direction, cost, previous: node, isFirstStretch });
            });
        }
        return null;
    }

    /**
     * The points of the route that ends in node, without the ones in the middle of a straight stretch.
     * @param {{ index: number[], direction: number, previous: any }} node
     * @param {(index: number[]) => Point} pointAt
     * @returns {Point[]}
     */
    static #nodePoints(node, pointAt) {
        /** @type {Point[]} */
        const points = [pointAt(node.index)];
        while (node.previous) {
            const isBend = node.previous.previous && node.previous.direction !== node.direction;
            if (isBend || !node.previous.previous) {
                points.unshift(pointAt(node.previous.index));
            }
            node = node.previous;
        }
        return points;
    }

    /**
     * @param {Point[]} points
     * @returns {number}
     */
    static #length(points) {
        let length = 0;
        for (let i = 1; i < points.length; i++) {
            length += Math.abs(points[i][0] - points[i - 1][0]) + Math.abs(points[i][1] - points[i - 1][1]);
        }
        return length;
    }
}
