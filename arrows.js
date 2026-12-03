/**
 * arrows.js
 *
 * CPU構成図の矢印（輪郭付きの塗りつぶし図形）の形を組み立てるファイルと、
 * 矢印の内部を転送中の数値（トークン）が動くアニメーションを担当するファイルです。
 * CPUのロジック（cpu-state.js / alu.js / control-unit.js など）には一切関知せず、
 * 「どの矢印のどこからどこへ、どの値を動かすか」を受け取って描くだけです。
 *
 * すべての矢印（バス・縦の矢印・コの字の戻り矢印）は、線と矢印の先端が一体になった
 * 1つの<polygon>として描画する（以前のstroke＋markerでは、矢印を太くすると線の端が
 * 矢印の先端からはみ出すため）。白（未使用）・オレンジ（使用中）の切り替えは、
 * <polygon>に付けるクラス.active（style.css）で行う。
 */

// 矢印の寸法（SVGのuser unit。CPU構成図は表示倍率1.0＝1user unitが1pxで表示する）。
// 数値を矢印の内部に表示できるよう、本体を太くしている
const ARROW_WIDTH = 25;        // 矢印の本体の基本の太さ（バスもこの太さ）
const ARROW_HEAD_WIDTH = 42;   // 矢印の先端（三角形）の底辺の基本の長さ（本体より17広い）
const ARROW_HEAD_LENGTH = 24;  // 矢印の先端（三角形）の長さ（底辺ARROW_HEAD_WIDTHに対して自然な三角形になる長さ）
// 両端に先端のある短い矢印（バスと各装置をつなぐ縦の矢印）で、先端のあいだに最低限残す本体の長さ。
// 矢印全体の長さは変えないため、先端2つで長さを使い切らないよう、足りないときは先端を短くする
const MIN_ARROW_SHAFT = 6;

// 転送中の数値の文字の大きさ（user unit）。数値は矢印に合わせて小さくせず、
// 収まらないときは矢印の幅のほうを広げる（setArrowWidth）
const TOKEN_FONT_SIZE = 27;
// 転送中の数値の中心を、矢印の先端の底辺（本体との境目）からどれだけ内側に置くか。
// 文字の高さの半分（27pxの太字の数字で約10）より大きくして、文字全体が本体の幅の中に
// 収まり、先端の斜めの部分にかからないようにする
const TOKEN_MARGIN = 11;
// 矢印（バス以外）の中で、数値の中心を、先端の底辺からどれだけ内側（本体側が正）に置くか。
// 負の値は、先端の中へ少し入ることを表す。数値は先端の斜めの部分にも少しかかる位置まで動かし、
// 短い縦の矢印でも、数値が動く距離を確保する（収まらない桁数のときは、矢印の幅を広げて収める）
const TOKEN_HEAD_MARGIN = -2;
// 数値の左右に確保する余白（矢印の本体の幅が、文字の幅＋この余白×2になるまで広げる）
const TOKEN_SIDE_PADDING = 6;
// 数字の高さ（太字の数字で文字の大きさの約0.72倍）の半分。矢印に収まるかの判定に使う
const TOKEN_GLYPH_HALF_HEIGHT_RATIO = 0.36;
// 矢印に収まるかの判定で、文字の左右にさらに確保する余白（user unit）
const TOKEN_FIT_MARGIN = 2;
// 文字を縮めてよい下限の倍率（極端な桁数のときだけ縮める。縮める前に、まず矢印を広げる）
const TOKEN_MIN_FONT_SHRINK = 0.4;
// 矢印を広げてよい幅の上限。これを超える桁数のときだけ、文字を縮めて収める
const TOKEN_MAX_ARROW_WIDTH = 150;
const SVG_NS = "http://www.w3.org/2000/svg";

// 矢印ごとの形の情報（placeArrowが登録し、数値の移動経路を求めるときに使う）
//   centerline : 矢印の中心線（折れ線。始点→終点の順）
//   unit       : 寸法の倍率（CPU構成図内のuser unitなら1、画面全体のpx座標のバスなら表示倍率）
//   tailHidden : 始点側が装置・バスの下に隠れている長さ（数値をその分だけ内側から動かす）
//   headStart / headEnd : 始点・終点に矢印の先端があるか
//   fixedWidth : trueなら数値に合わせて幅を広げない（バス。太さが装置の配置の基準になっているため）
const arrowRegistry = {};

// 転送中の数値に合わせて、基本の太さより広げている矢印（id → 現在の太さ）。
// 転送が終わると元の太さに戻す（clearTokens）。広げている間にレイアウトが
// 引き直されても（placeArrow）、広げた太さのままにする
const widenedArrows = new Map();

// --- 矢印の形 ---

function arrowDirection(from, to) {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy) || 1;
    return [dx / length, dy / length];
}

// 中心線（折れ線。直角に曲がってよい）から、本体の太さと両端の矢印の先端を含む
// 1つの多角形（polygon用のpoints文字列）を組み立てる。
// 本体は中心線の左右にそれぞれ太さの半分ずつ広げ、折れ曲がりの角は直角のまま（マイター）に
// つなぐ。先端は終点（headEnd）・始点（headStart）それぞれに三角形を付け、
// その長さぶん本体を短くする。
// widthは縦向きの区間の太さ（数値の幅に合わせて広げるのはこの区間）。横向きの区間は、
// 数値の高さだけ通れればよく、周囲の装置との間隔も限られているため、いつも基本の太さにする。
function buildArrowPolygonPoints(centerline, { headStart = false, headEnd = false, unit = 1, width = ARROW_WIDTH } = {}) {
    const headExtra = (ARROW_HEAD_WIDTH - ARROW_WIDTH) * unit;
    const headLength = ARROW_HEAD_LENGTH * unit;

    const shaft = centerline.map((p) => [p[0], p[1]]);
    const last = shaft.length - 1;
    let startTip = null;
    let endTip = null;

    // 1本の線分の両端に先端を付けるときは、本体が最低限残るよう、先端の長さを左右同じ長さの
    // 半分ずつまでにする（先に片方を縮めたあとの長さで計算すると、左右で長さが違ってしまうため、
    // 縮める前の線分の長さから先に求めておく）
    const bothHeadsLimit =
        headStart && headEnd && shaft.length === 2
            ? (Math.hypot(shaft[1][0] - shaft[0][0], shaft[1][1] - shaft[0][1]) - MIN_ARROW_SHAFT * unit) / 2
            : Infinity;

    // 先端の三角形の長さぶん、本体の端を内側へ縮める
    const shrink = (index, neighbor) => {
        const segmentLength = Math.hypot(
            shaft[neighbor][0] - shaft[index][0],
            shaft[neighbor][1] - shaft[index][1]
        );
        const length = Math.max(Math.min(headLength, segmentLength, bothHeadsLimit), 0);
        const direction = arrowDirection(shaft[index], shaft[neighbor]);
        const tip = shaft[index].slice();
        shaft[index] = [tip[0] + direction[0] * length, tip[1] + direction[1] * length];
        return tip;
    };
    if (headEnd) {
        endTip = shrink(last, last - 1);
    }
    if (headStart) {
        startTip = shrink(0, 1);
    }

    // 線分ごとの左向きの法線と、左右へ広げる距離（太さの半分）
    const normals = [];
    const halves = [];
    for (let i = 0; i < last; i += 1) {
        const [dx, dy] = arrowDirection(shaft[i], shaft[i + 1]);
        normals.push([-dy, dx]);
        const vertical = Math.abs(dy) > Math.abs(dx);
        halves.push(((vertical ? width : ARROW_WIDTH) * unit) / 2);
    }

    // 頂点ごとの、左へ広げるずれ。折れ曲がる頂点は、前後それぞれの線分から
    // 自分の半幅だけ離れた角の位置（直角の曲がりなので、法線ごとの半幅の和）
    const offsets = shaft.map((_, i) => {
        if (i === 0) return [normals[0][0] * halves[0], normals[0][1] * halves[0]];
        if (i === last) return [normals[last - 1][0] * halves[last - 1], normals[last - 1][1] * halves[last - 1]];
        const a = normals[i - 1];
        const b = normals[i];
        if (a[0] * b[0] + a[1] * b[1] > 0.99) {
            return [a[0] * halves[i - 1], a[1] * halves[i - 1]];
        }
        return [a[0] * halves[i - 1] + b[0] * halves[i], a[1] * halves[i - 1] + b[1] * halves[i]];
    });

    const left = shaft.map((p, i) => [p[0] + offsets[i][0], p[1] + offsets[i][1]]);
    const right = shaft.map((p, i) => [p[0] - offsets[i][0], p[1] - offsets[i][1]]);

    const polygon = [...left];
    if (endTip) {
        const n = normals[last - 1];
        const base = shaft[last];
        const half = halves[last - 1] + headExtra / 2;
        polygon.push([base[0] + n[0] * half, base[1] + n[1] * half]);
        polygon.push(endTip);
        polygon.push([base[0] - n[0] * half, base[1] - n[1] * half]);
    }
    polygon.push(...right.reverse());
    if (startTip) {
        const n = normals[0];
        const base = shaft[0];
        const half = halves[0] + headExtra / 2;
        polygon.push([base[0] - n[0] * half, base[1] - n[1] * half]);
        polygon.push(startTip);
        polygon.push([base[0] + n[0] * half, base[1] + n[1] * half]);
    }
    return polygon.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(" ");
}
// idの<polygon>に矢印の形を設定し、数値の移動経路を求めるための情報を登録する
function placeArrow(id, centerline, { headStart = false, headEnd = false, unit = 1, tailHidden = 0, fixedWidth = false } = {}) {
    const element = document.getElementById(id);
    if (!element) {
        return;
    }
    const width = widenedArrows.get(id) ?? ARROW_WIDTH;
    element.setAttribute("points", buildArrowPolygonPoints(centerline, { headStart, headEnd, unit, width }));
    arrowRegistry[id] = { centerline, unit, tailHidden, headStart, headEnd, fixedWidth };
}

// idの矢印の本体の太さを変える（中心線・先端の有無はそのまま）。
// 基本の太さより広げた矢印は、clearTokens()で元の太さに戻す
function setArrowWidth(id, width) {
    const info = arrowRegistry[id];
    const element = document.getElementById(id);
    if (!info || !element) {
        return;
    }
    const { centerline, unit, headStart, headEnd } = info;
    element.setAttribute("points", buildArrowPolygonPoints(centerline, { headStart, headEnd, unit, width }));
    if (width > ARROW_WIDTH) {
        widenedArrows.set(id, width);
    } else {
        widenedArrows.delete(id);
    }
}
// --- 数値の移動経路 ---

function polylineLength(points) {
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
        total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    return total;
}

// 折れ線のうち、始点からの距離がstart〜endの区間だけを取り出す
function slicePolyline(points, start, end) {
    const total = polylineLength(points);
    if (end <= start) {
        const middle = (start + end) / 2;
        return [pointAlong(points, total ? middle / total : 0)];
    }
    const result = [pointAlong(points, start / total)];
    let travelled = 0;
    for (let i = 1; i < points.length; i += 1) {
        travelled += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        if (travelled > start && travelled < end) {
            result.push(points[i]);
        }
    }
    result.push(pointAlong(points, end / total));
    return result;
}

// 折れ線の上の、始点から全長のfraction（0〜1）の位置の座標
function pointAlong(points, fraction) {
    if (points.length === 1) {
        return points[0];
    }
    const target = polylineLength(points) * Math.min(Math.max(fraction, 0), 1);
    let travelled = 0;
    for (let i = 1; i < points.length; i += 1) {
        const segment = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        if (travelled + segment >= target || i === points.length - 1) {
            const t = segment ? (target - travelled) / segment : 0;
            return [
                points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t,
                points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t,
            ];
        }
        travelled += segment;
    }
    return points[points.length - 1];
}

// 矢印の中で、数値の中心が動ける経路（中心線から、矢印の先端・隠れている部分・端の
// 余白を除いた区間）を返す
function arrowTrack(id) {
    const info = arrowRegistry[id];
    if (!info) {
        return null;
    }
    const { centerline, unit, tailHidden, headStart, headEnd } = info;
    const total = polylineLength(centerline);
    const startMargin = (headStart ? ARROW_HEAD_LENGTH + TOKEN_HEAD_MARGIN : tailHidden + TOKEN_MARGIN) * unit;
    const endMargin = (headEnd ? ARROW_HEAD_LENGTH + TOKEN_HEAD_MARGIN : TOKEN_MARGIN) * unit;
    return { points: slicePolyline(centerline, startMargin, total - endMargin), unit };
}

// バス（水平な矢印）の中での、数値の移動経路。from・toには
//   "start" / "end" : バスの左端・右端（メモリ表側）の先端の手前（数値の左右の半分が先端にかからない位置）
//   矢印のid        : その矢印（バスにつながる縦の矢印）の真下・真上の位置
// を指定できる。バスは画面全体のpx座標、縦の矢印はCPU構成図内の座標のため、
// 縦の矢印の位置は実際の表示位置（getBoundingClientRect）から求める。
function busTrack(busId, from, to, halfTextWidth = 0) {
    const info = arrowRegistry[busId];
    const mainEl = document.getElementById("main-columns");
    if (!info || !mainEl) {
        return null;
    }
    const { centerline, unit } = info;
    const y = centerline[0][1];
    // バスの両端では、文字の左右の半分（数値の桁数ぶん）も、先端の底辺より内側に収める
    const inner = (ARROW_HEAD_LENGTH + TOKEN_MARGIN) * unit + halfTextWidth * unit;
    const startX = centerline[0][0] + inner;
    const endX = centerline[centerline.length - 1][0] - inner;
    const mainRect = mainEl.getBoundingClientRect();
    // 画面全体の拡大・縮小（script.jsのfitAppToViewport）の倍率。画面上の位置を、
    // バスのSVGの座標（拡大・縮小前のpx）に直すために割る
    const layoutScale = mainEl.offsetWidth ? mainRect.width / mainEl.offsetWidth : 1;
    const xOf = (spec) => {
        if (spec === "start") return startX;
        if (spec === "end") return endX;
        const element = document.getElementById(spec);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return ((rect.left + rect.right) / 2 - mainRect.left) / layoutScale;
    };
    const x1 = xOf(from);
    const x2 = xOf(to);
    if (x1 === null || x2 === null) {
        return null;
    }
    return { points: [[x1, y], [x2, y]], unit };
}

// --- 転送中の数値（トークン） ---

// 画面上に出している数値と、動かしているアニメーションの管理
let activeTokens = [];

// 画面上の転送中の数値をすべて消し、動いているアニメーションも止める。
// 数値に合わせて広げていた矢印も、基本の太さに戻す
function clearTokens() {
    activeTokens.forEach((token) => {
        if (token.frameId !== null) {
            cancelAnimationFrame(token.frameId);
        }
        token.element.remove();
    });
    activeTokens = [];
    [...widenedArrows.keys()].forEach((id) => setArrowWidth(id, ARROW_WIDTH));
}

// points属性の文字列を、座標の配列にする
function parsePolygonPoints(text) {
    return text.trim().split(/\s+/).map((pair) => pair.split(",").map(Number));
}

// 点(x, y)が多角形の内側にあるか（偶奇規則）
function pointInPolygon(polygon, x, y) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
        const [xi, yi] = polygon[i];
        const [xj, yj] = polygon[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside;
}

// 転送中の数値を1つ、矢印の中に出して動かす。
// 文字の大きさはTOKEN_FONT_SIZEで固定し、矢印の本体に収まらない桁数のときは、
// 文字を縮めるのではなく矢印のほうを数値の幅に合わせて広げる（バスは太さが装置の配置の
// 基準のため広げないが、バスの太さは文字の高さに対して十分ある）。
//   route : { arrow, reverse }  矢印の中心線に沿って（reverseなら逆向きに）動く
//         | { bus, from, to }   バスの中で、fromの位置からtoの位置へ動く（busTrack参照）
//   value : 表示する数値（負の数・複数桁も可）
//   from / to : 経路の何割の位置から何割の位置まで動かすか（0〜1。同じ値なら動かさず置くだけ）
//   duration  : 動かす時間（ミリ秒）
function showToken(route, value, { from = 0, to = 1, duration = 0 } = {}) {
    const parentId = route.bus || route.arrow;
    const parent = document.getElementById(parentId)?.parentNode;
    const info0 = arrowRegistry[parentId];
    if (!info0 || !parent) {
        return;
    }
    const unit0 = info0.unit;

    const text = String(value);
    const element = document.createElementNS(SVG_NS, "text");
    element.setAttribute("class", "arrow-token");
    element.setAttribute("font-size", (TOKEN_FONT_SIZE * unit0).toFixed(2));
    element.textContent = text;
    parent.appendChild(element);

    // 経路は、文字の幅を測ってから求める（バスの端で文字が先端にかからない位置にするため）
    const measuredWidth = element.getBBox().width / unit0;
    const track = route.bus
        ? busTrack(route.bus, route.from, route.to, measuredWidth / 2)
        : arrowTrack(route.arrow);
    if (!track) {
        element.remove();
        return;
    }
    const points = route.reverse ? [...track.points].reverse() : track.points;

    // 実際の文字の幅（太字の数字・負の符号を含む）を測り、矢印に収まらなければ矢印を広げる。
    // 収まるかどうかは、矢印の実際の形（先端の斜めの部分も含む）に、文字の四隅が入るかで判定する
    // （先端を長くすると、本体が短い矢印では、文字が先端の斜めの部分にかかるため）。
    // 広げても上限を超える桁数のときだけ、収まる大きさまで文字を縮める
    const textWidth = element.getBBox().width / track.unit;
    const info = arrowRegistry[route.arrow];
    if (info && !info.fixedWidth) {
        const unit = track.unit;
        // 文字を縮める倍率（1なら縮めない）。矢印を上限まで広げても収まらないときだけ、小さくする
        let fontShrink = 1;
        const positions = [pointAlong(points, from), pointAlong(points, to)];
        const fits = (width) => {
            const halfTextW = (textWidth * unit * fontShrink) / 2 + TOKEN_FIT_MARGIN * unit;
            const halfTextH = TOKEN_FONT_SIZE * unit * fontShrink * TOKEN_GLYPH_HALF_HEIGHT_RATIO;
            const polygon = parsePolygonPoints(
                buildArrowPolygonPoints(info.centerline, {
                    headStart: info.headStart, headEnd: info.headEnd, unit, width,
                })
            );
            return positions.every(([x, y]) =>
                [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([sx, sy]) =>
                    pointInPolygon(polygon, x + sx * halfTextW, y + sy * halfTextH)
                )
            );
        };
        let width = Math.max(ARROW_WIDTH, textWidth + TOKEN_SIDE_PADDING * 2);
        while (width < TOKEN_MAX_ARROW_WIDTH && !fits(width)) {
            width += 4;
        }
        width = Math.min(width, TOKEN_MAX_ARROW_WIDTH);
        // 上限まで広げても収まらない極端な桁数のときだけ、収まるまで文字を少しずつ縮める
        while (!fits(width) && fontShrink > TOKEN_MIN_FONT_SHRINK) {
            fontShrink *= 0.95;
        }
        if (width > (widenedArrows.get(route.arrow) ?? ARROW_WIDTH)) {
            setArrowWidth(route.arrow, width);
        }
        if (fontShrink < 1) {
            element.setAttribute("font-size", (TOKEN_FONT_SIZE * unit * fontShrink).toFixed(2));
        }
    }    const token = { element, frameId: null };
    activeTokens.push(token);

    const place = (fraction) => {
        const [x, y] = pointAlong(points, fraction);
        element.setAttribute("x", x.toFixed(2));
        element.setAttribute("y", y.toFixed(2));
    };

    place(from);
    if (from === to || duration <= 0) {
        place(to);
        return;
    }
    const startedAt = performance.now();
    const tick = (now) => {
        const progress = Math.min((now - startedAt) / duration, 1);
        place(from + (to - from) * progress);
        token.frameId = progress < 1 ? requestAnimationFrame(tick) : null;
    };
    token.frameId = requestAnimationFrame(tick);
}
