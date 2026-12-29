// @ts-check
/** @typedef {"left" | "right" | "top" | "bottom"} Side */
/** @typedef {{ minX: number, maxX: number, minY: number, maxY: number }} Rect */
/**
 * Where the user put a middle segment, within the range it can slide in: a fraction of that range,
 * or, if the range is open on one side, how far from its closed end.
 * @typedef {{ fraction?: number, offset?: number }} SegmentAdjustment
 */
/** @typedef {{ low: number, high: number, current: number }} SegmentRange */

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
    /**
     * @param {number} diffX
     * @param {number} diffY
     */
    translate(diffX, diffY) {
        this.points = this.points.map(([x, y]) => [x + diffX, y + diffY]);
    }

    /**
     * The directions of the segments in order, e.g. "RDR" for right, down, right, and "0" for no length. Routes with the same directions
     * have the same shape, so adjustments of one apply to the other.
     * @param {Point[]} points
     * @returns {string}
     */
    static shapeOf(points) {
        return points.slice(1).map(([x, y], i) => {
            const [px, py] = points[i];
            if (x === px && y === py) {
                return "0";
            }
            return x !== px ? (x > px ? "R" : "L") : (y > py ? "D" : "U");
        }).join("");
    }

    /**
     * Places the middle segments of a route, the ones not touching from or to. Each slides in the range where it
     * keeps the route's shape and its distance to the rects. It goes where adjustments say, else halfway in its range,
     * or margin from the rect if the range is open on one side. So it moves smoothly when the rects do.
     * @param {Point[]} points
     * @param {Rect} from @param {Rect} to @param {number} margin @param {Rect[]} obstacles
     * @param {(SegmentAdjustment | null)[]} [adjustments] - by segment index
     * @returns {Point[]}
     */
    static placeMiddleSegments(points, from, to, margin, obstacles, adjustments = []) {
        let placed = points.map(([x, y]) => /** @type {Point} */([x, y]));
        // A segment's range depends on where its neighbors are, so a second pass settles them
        for (let pass = 0; pass < 2; pass++) {
            for (let i = 1; i < placed.length - 2; i++) {
                const range = this.segmentRange(placed, i, from, to, margin, obstacles);
                if (range) {
                    placed = this.withSegmentAt(placed, i, this.#positionInRange(range, adjustments[i] ?? null));
                }
            }
        }
        return placed;
    }

    /**
     * Where a middle segment can slide to, keeping the route's shape and its distance to the rects.
     * @param {Point[]} points
     * @param {number} index - of the segment
     * @param {Rect} from @param {Rect} to @param {number} margin @param {Rect[]} obstacles
     * @returns {SegmentRange | null} null if it is not a middle segment, or already too close to a rect.
     * low and high are infinite if it can slide on without end.
     */
    static segmentRange(points, index, from, to, margin, obstacles) {
        if (index < 1 || index > points.length - 3) {
            return null;
        }
        const dim = this.#segmentCoordinate(points, index);
        const current = Math.round(points[index][dim]);
        const shape = this.shapeOf(points);
        const isValid = (/** @type {number} */ coordinate) => {
            const moved = this.withSegmentAt(points, index, coordinate);
            return this.shapeOf(moved) === shape && [index - 1, index, index + 1]
                .every(k => this.#isSegmentClear(moved, k, from, to, margin, obstacles));
        };
        if (!isValid(current)) {
            return null;
        }
        const limit = 3000;
        let low = current;
        while (low > current - limit && isValid(low - 1)) low--;
        let high = current;
        while (high < current + limit && isValid(high + 1)) high++;
        return {
            low: low === current - limit ? -Infinity : low,
            high: high === current + limit ? Infinity : high,
            current,
        };
    }

    /**
     * How a middle segment is placed within its range, to place it the same way when the rects move.
     * @param {SegmentRange} range
     * @returns {SegmentAdjustment | null}
     */
    static adjustmentInRange({ low, high, current }) {
        if (isFinite(low) && isFinite(high)) {
            return { fraction: high === low ? 0.5 : (current - low) / (high - low) };
        }
        if (isFinite(low) || isFinite(high)) {
            return { offset: isFinite(low) ? current - low : high - current };
        }
        return null;
    }

    /**
     * @param {SegmentRange} range
     * @param {SegmentAdjustment | null} adjustment
     * @returns {number}
     */
    static #positionInRange({ low, high, current }, adjustment) {
        if (isFinite(low) && isFinite(high)) {
            return Math.round(low + (adjustment?.fraction ?? 0.5) * (high - low));
        }
        const offset = Math.max(0, adjustment?.offset ?? 0);
        if (isFinite(low)) {
            return low + offset;
        }
        if (isFinite(high)) {
            return high - offset;
        }
        return current;
    }

    /**
     * The route with a segment moved sideways to coordinate, its neighbors stretching along.
     * @param {Point[]} points
     * @param {number} index - of the segment
     * @param {number} coordinate
     * @returns {Point[]}
     */
    static withSegmentAt(points, index, coordinate) {
        const dim = this.#segmentCoordinate(points, index);
        return points.map((point, i) => {
            if (i !== index && i !== index + 1) {
                return point;
            }
            /** @type {Point} */
            const moved = [point[0], point[1]];
            moved[dim] = coordinate;
            return moved;
        });
    }

    /**
     * @param {Point[]} points
     * @param {number} index - of a segment
     * @returns {0 | 1} the coordinate the segment slides in: y for a horizontal segment, x for a vertical one
     */
    static #segmentCoordinate(points, index) {
        return points[index][1] === points[index + 1][1] ? 1 : 0;
    }

    /**
     * Whether a segment keeps margin from the rects, as #gridRoute requires. The first segment goes straight out of
     * from, and the last straight into to, so they need no distance to the rect they touch, nor to the other one.
     * @param {Point[]} points
     * @param {number} index - of the segment
     * @param {Rect} from @param {Rect} to @param {number} margin @param {Rect[]} obstacles
     * @returns {boolean}
     */
    static #isSegmentClear(points, index, from, to, margin, obstacles) {
        const p = points[index];
        const q = points[index + 1];
        const isFirst = index === 0;
        const isLast = index === points.length - 2;
        const clearance = isFirst || isLast ? 0 : margin;
        const fromBlocked = !isFirst && this.#crosses(from, p, q, clearance);
        const toBlocked = !isLast && this.#crosses(to, p, q, clearance);
        return !fromBlocked && !toBlocked && !obstacles.some(rect => this.#crosses(rect, p, q, clearance));
    }

    /** @type {Record<Side, Point>} */
    static #outward = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
    static #bendCost = 40;
    /** How far off a straight line a point may be, and still be reached straight */
    static #pointSnap = 8;
    /** How close to a corner of a rect a route may leave or enter it, so the arrow head stays within the side */
    static #cornerInset = 7;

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
     * The point on side of rect nearest to point, at least #cornerInset from the corners, rounded to whole pixels.
     * It is the middle of the side if that is less than snap away.
     * @param {Rect} rect
     * @param {Side} side
     * @param {Point} point
     * @param {number} [snap]
     * @returns {Point}
     */
    static pointOnSide(rect, side, point, snap = 0) {
        const middle = this.#sideCenter(rect, side);
        const across = /** @type {0 | 1} */ (this.#outward[side][0] === 0 ? 0 : 1);
        const [low, high] = this.#sideRange(rect, across);
        const along = Math.round(Math.min(high, Math.max(low, point[across])));
        /** @type {Point} */
        const result = [...middle];
        result[across] = Math.abs(along - middle[across]) < snap ? middle[across] : along;
        return result;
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
     * The cheapest route from one of fromSides of from, to one of toSides of to. It is straight when the sides face
     * each other, and otherwise leaves and enters at the middle of the sides, or at fromAt and toAt, and bends margin
     * away from the rects.
     * @param {Rect} from - may be a point, a rect without size
     * @param {Side[]} fromSides
     * @param {Rect} to - may be a point
     * @param {Side[]} toSides
     * @param {number} margin
     * @param {object} [options]
     * @param {Rect[]} [options.obstacles] - other rects to keep margin away from
     * @param {Point} [options.fromAt] - where on its border to leave from, if it is on the side the route leaves through
     * @param {Point} [options.toAt] - where on its border to enter to, if it is on the side the route enters through
     * @returns {Point[] | null} null if there is no route, e.g. when the rects overlap
     */
    static route(from, fromSides, to, toSides, margin, { obstacles = [], fromAt, toAt } = {}) {
        const routes = fromSides.flatMap(fromSide => toSides.map(toSide => {
            const start = this.#sidePoint(from, fromSide, fromAt) ?? this.#sideCenter(from, fromSide);
            const givenEnd = this.#sidePoint(to, toSide, toAt);
            const end = givenEnd ?? this.#sideCenter(to, toSide);
            return this.#straightRoute(from, fromSide, start, to, toSide, end, givenEnd !== null, obstacles)
                ?? this.#gridRoute(from, fromSide, start, to, toSide, end, margin, obstacles);
        })).filter(route => route !== null);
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
     * The range in dim of where a route may leave or enter rect, #cornerInset in from its corners.
     * @param {Rect} rect
     * @param {0 | 1} dim
     * @returns {[number, number]}
     */
    static #sideRange(rect, dim) {
        const [low, high] = this.#range(rect, dim);
        const inset = Math.min(this.#cornerInset, (high - low) / 2);
        return [low + inset, high - inset];
    }

    /**
     * Where a route leaves or enters rect through side, if at is on that side.
     * @param {Rect} rect
     * @param {Side} side
     * @param {Point} [at]
     * @returns {Point | null}
     */
    static #sidePoint(rect, side, at) {
        const middle = this.#sideCenter(rect, side);
        if (!at) {
            return null;
        }
        const across = /** @type {0 | 1} */ (this.#outward[side][0] === 0 ? 0 : 1);
        const along = 1 - across;
        const [low, high] = this.#sideRange(rect, across);
        const isOnSide = Math.abs(at[along] - middle[along]) <= 1 && low <= at[across] && at[across] <= high;
        if (!isOnSide) {
            return null;
        }
        /** @type {Point} */
        const point = [...middle];
        point[across] = at[across];
        return point;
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
     * A straight route, if the sides face each other and overlap. It goes through end if it can, else start,
     * else the middle of the overlap. The start may slide along its side, but a pinned end at most #pointSnap.
     * A point to counts as overlapping when it is at most #pointSnap off, so the route may end beside it.
     * @param {Rect} from @param {Side} fromSide @param {Point} start
     * @param {Rect} to @param {Side} toSide @param {Point} end @param {boolean} isEndPinned
     * @param {Rect[]} obstacles
     * @returns {Point[] | null}
     */
    static #straightRoute(from, fromSide, start, to, toSide, end, isEndPinned, obstacles) {
        const [dx, dy] = this.#outward[fromSide];
        const [toDx, toDy] = this.#outward[toSide];
        if (dx !== -toDx || dy !== -toDy) {
            return null;
        }
        const along = dx !== 0 ? 0 : 1;
        const across = /** @type {0 | 1} */ (1 - along);
        const sign = dx + dy;
        const fromEdge = start[along];
        const toEdge = end[along];
        if ((toEdge - fromEdge) * sign <= 0) {
            return null;
        }
        const [fromLow, fromHigh] = this.#sideRange(from, across);
        const [toLow, toHigh] = this.#sideRange(to, across);
        const snap = toLow === toHigh ? this.#pointSnap : 0;
        const low = Math.max(fromLow, toLow - snap);
        const high = Math.min(fromHigh, toHigh + snap);
        if (low > high) {
            return null;
        }
        const isInOverlap = (/** @type {number} */ a) => low <= a && a <= high;
        let crossing = [end[across], start[across]].find(isInOverlap) ?? Math.round((low + high) / 2);
        if (isEndPinned && !isInOverlap(end[across])) {
            crossing = Math.min(high, Math.max(low, end[across]));
            if (Math.abs(crossing - end[across]) > this.#pointSnap) {
                return null;
            }
        }
        /** @type {(a: number) => Point} */
        const point = a => along === 0 ? [a, crossing] : [crossing, a];
        const route = [point(fromEdge), point(toEdge)];
        return obstacles.some(rect => this.#crosses(rect, route[0], route[1], 0)) ? null : route;
    }

    /**
     * Searches the cheapest route along a grid of lines through start and end, margin outside the rects
     * and halfway between them. Segments keep margin away from the rects, except the first and the last,
     * which go straight out of from and into to.
     * @param {Rect} from @param {Side} fromSide @param {Point} start
     * @param {Rect} to @param {Side} toSide @param {Point} end @param {number} margin
     * @param {Rect[]} obstacles - kept margin away from, but for the first and last stretch, which only may not cross them
     * @returns {Point[] | null}
     */
    static #gridRoute(from, fromSide, start, to, toSide, end, margin, obstacles) {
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
            const hugging = [from, to, ...obstacles].flatMap(rect => {
                const [low, high] = this.#range(rect, dim);
                return [low - margin, high + margin];
            });
            const lines = [start[dim], end[dim], ...hugging];
            if (fromHigh < toLow) lines.push((fromHigh + toLow) / 2);
            if (toHigh < fromLow) lines.push((toHigh + fromLow) / 2);
            return { lines: [...new Set(lines)].sort((a, b) => a - b), hugging: new Set(hugging) };
        };
        const grid = [gridLines(0), gridLines(1)];
        const startIndex = [grid[0].lines.indexOf(start[0]), grid[1].lines.indexOf(start[1])];
        const endIndex = [grid[0].lines.indexOf(end[0]), grid[1].lines.indexOf(end[1])];
        const pointAt = (/** @type {number[]} */ [i, j]) => /** @type {Point} */([grid[0].lines[i], grid[1].lines[j]]);

        const crosses = this.#crosses;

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
                const obstacleClearance = isFirstStretch || isLastStretch ? 0 : margin;
                const obstacleBlocked = obstacles.some(rect => crosses(rect, p, q, obstacleClearance));
                if (fromBlocked || toBlocked || obstacleBlocked) return;
                const length = Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]);
                const isHugging = dx !== 0 ? grid[1].hugging.has(p[1]) : grid[0].hugging.has(p[0]);
                const cost = node.cost + length * (isHugging ? 1.02 : 1) + (direction === node.direction ? 0 : this.#bendCost);
                open.push({ index, direction, cost, previous: node, isFirstStretch });
            });
        }
        return null;
    }

    /**
     * Whether the segment from p to q comes closer than clearance to rect.
     * @param {Rect} rect @param {Point} p @param {Point} q @param {number} clearance
     * @returns {boolean}
     */
    static #crosses(rect, [x0, y0], [x1, y1], clearance) {
        return Math.max(x0, x1) > rect.minX - clearance && Math.min(x0, x1) < rect.maxX + clearance &&
            Math.max(y0, y1) > rect.minY - clearance && Math.min(y0, y1) < rect.maxY + clearance;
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
