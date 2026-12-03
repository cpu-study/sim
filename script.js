/**
 * script.js
 *
 * 画面の表示・操作を担当します。
 * CPUのロジック自体（cpu-state.js / output-device-state.js /
 * input-device-state.js / alu.js / control-unit.js）は一切変更せず、
 * それらが提供する関数を呼び出すだけです。
 */

// オペランドを持たない命令
const OPCODES_WITHOUT_OPERAND = ["ADD", "SUB"];

// ジャンプ先のオペランドを持つ命令（行の挿入・削除時に補正が必要なもの）
const JUMP_OPCODES = ["JUMP_GT_ZERO", "JUMP_Z"];

// プログラムメモリの行数の下限・上限
const MIN_PROGRAM_MEMORY_ROWS = 1;
const MAX_PROGRAM_MEMORY_ROWS = 20;

// CPU構成図の上側バス・下側バスの上側の縁（線の部分の上端）は、それぞれプログラムメモリ表・
// データメモリ表の表の上端（見出しと0番地の行の境目）の高さに揃える
// （中心線を揃えると、上側バスの左端の矢印が「CPU構成図」の見出しの文字に重なるため）
// （updateTopBusOffset・
// updateBottomClusterOffsetで使う）。上下のバスで同じ基準を使うことで、
// 2本の横矢印がそれぞれのメモリ表に対して同じ位置関係で揃って見える。
// 実際の表示位置（getBoundingClientRect）を毎回測って合わせるため、画面幅や
// 行数が変わっても位置がずれない。

// 上側・下側バスの、中心線から上下の縁までの距離（SVGのuser unit。バスの太さの半分。
// 太さはarrows.jsのARROW_WIDTH）。バスにつながる縦線の矢印の先端を、バスの中心ではなく
// バスの縁にぴったり当てるために使う（バスはCPU構成図より手前に描かれるため、
// 先端を中心に置くと矢印の先が隠れてしまう）
const BUS_HALF_WIDTH = ARROW_WIDTH / 2;

// 上側バス（top-bus-line）の、移動前の中心線のy座標（SVGのuser unit）
const TOP_BUS_BASE_Y = 12;
// 上側バスの中心線を、プログラムメモリ表の上端から上へ離す距離（SVGのuser unit）。
// バスの矢印の先端は中心線から下へ21（先端の底辺の半分）広がる。黒い矢印が0行目を指すとき
// （表の上端の約11.5下）にその先端と重ならないよう、17上げている
const TOP_BUS_ABOVE_TABLE = 17;
// 上側バス → 制御装置の縦矢印の終点（制御装置の上端）のy座標。
// 上側バスの下端との間に、矢印の先端と数値が入る長さを確保するため、位置を下げてある
const CONTROL_UNIT_TOP_Y = 60;
// 制御装置の下端のy座標（制御装置 ⇔ 下側バスの縦矢印の始点）
const CONTROL_UNIT_BOTTOM_Y = 124;

// CPU構成図（#cpu-diagram）のviewBoxの幅。表示幅との比率（＝表示倍率）を求めるのに使う
// （画面上のpxの差を、SVGのuser unit（d属性やtranslateの単位）に換算するため）。
// 装置が収まる最小限の幅にして、バスの横の長さを短くしている
const DIAGRAM_VIEWBOX_WIDTH = 520;

// プログラムメモリ・データメモリへの接続線の矢印の先端を、メモリの左端に確実に
// 接して見えるようにするための、ごくわずかな重なり量（px）。
// 矢印の先端は幾何学的にはメモリの左端とぴったり同じ座標になるが、三角形の先端は
// 面積が0に近づくためアンチエイリアスで薄くフェードし、「少し手前で止まっている」
// ように見えてしまう。その見た目のズレを打ち消すため、矢印の先端（＝接続線の終点）
// だけをメモリの左端よりほんの少しだけ内側に重ねる。
const ARROW_TIP_OVERSHOOT = 3;

// 制御装置 ⇔ 実行中のプログラムメモリの行への黒い矢印（updateControlToRowConnector参照）。
// プログラムメモリ表の左端より、この分だけ手前（左）で高さを切り替える
// （表のすぐ外側で縦に曲がり、表に入る直前は水平になるようにするため）。
const CONTROL_ROW_ARROW_TURN_MARGIN = 20;

// 命令表記（表示だけの切り替え。内部のopcode文字列やCPUロジックは変更しない）
const ASSEMBLY_LABELS = {
    LOAD_A: "LOAD_A",
    LOAD_B: "LOAD_B",
    STORE_A: "STORE_A",
    STORE_B: "STORE_B",
    ADD: "ADD",
    SUB: "SUB",
    JUMP_GT_ZERO: "JUMP >0",
    JUMP_Z: "JUMP =0",
    IN: "IN",
    OUT: "OUT",
};

const BEGINNER_LABELS = {
    LOAD_A: "A ← □",
    LOAD_B: "B ← □",
    STORE_A: "A → □",
    STORE_B: "B → □",
    ADD: "＋",
    SUB: "－",
    JUMP_GT_ZERO: "JUMP >0",
    JUMP_Z: "JUMP =0",
    IN: "IN",
    OUT: "OUT",
};

// 現在の命令表記モード（"beginner" | "assembly"）
let notationMode = "beginner";

// 画面表示用の命令ラベル（現在のnotationModeに応じて切り替わる）
function instructionLabel(opcode) {
    const table = notationMode === "beginner" ? BEGINNER_LABELS : ASSEMBLY_LABELS;
    return table[opcode] || opcode;
}

// 制御装置の枠内に表示する、命令の種類（ロード命令／ストア命令／演算命令／分岐命令／
// 入力命令／出力命令）
const INSTRUCTION_CATEGORY_LABELS = {
    LOAD_A: "ロード命令",
    LOAD_B: "ロード命令",
    STORE_A: "ストア命令",
    STORE_B: "ストア命令",
    ADD: "演算命令",
    SUB: "演算命令",
    JUMP_Z: "分岐命令",
    JUMP_GT_ZERO: "分岐命令",
    IN: "入力命令",
    OUT: "出力命令",
};

// --- 状態 ---
let cpuState = createCPUState();
let outputDeviceState = createOutputDeviceState();
// IN命令用の入力装置の状態。あらかじめ画面上で設定した値（values）を、
// IN命令が実行されるたびに先頭から1つずつ消費する（nextIndex）。
// リセットではnextIndexだけを0に戻し、valuesは保持する（rewindInputDeviceState）。
let inputDeviceState = createInputDeviceState();

// リセット時に戻すための「実行前のデータメモリ」のスナップショット
let initialDataMemory = [...cpuState.dataMemory];

// 現在プログラムメモリ表で選択されている番地（未選択はnull）
let selectedAddress = null;

// 現在実行している命令の番地（プログラムメモリ表で.executingの強調表示を付ける行。
// まだ実行していないときはnull）。
// PCの値（次に実行する番地）とは別物で、命令の実行が始まった時点でその命令の番地にし、
// 次の命令の実行が始まるまで（その命令のアニメーションが終わった後も）同じ番地のままにする。
let executingAddress = null;

// アニメーションの処理段階に応じて強調する行（なければnull）。
// highlightedDataAddress : 読み取り・書き込み対象のデータメモリの行（.accessing）
// jumpTargetAddress      : JUMP命令の移動先として示すプログラムメモリの行（.jump-target）
let highlightedDataAddress = null;
let jumpTargetAddress = null;

// 命令の実行後の値をデータメモリ表へ出すタイミングを遅らせるための、表示用の値。
// control-unit.jsのstep()は、アニメーション前にデータメモリを書き換え済みのため、
// 再生中はこちら（実行前の値）を表に出し、書き込みの段階（reveal: "dataMemory"）で
// nullに戻して実行後の値を出す。null のときは cpuState.dataMemory をそのまま表示する。
let dataMemoryDisplayOverride = null;

// --- 自動実行（「実行」ボタン）の状態 ---
let isAutoRunning = false;      // 自動実行中かどうか（「実行」ボタンの表示切り替えに使う）
let isAnimating = false;        // 1命令ぶんのアニメーション再生中かどうか（他の操作をロックするのに使う）
let autoRunTimerId = null;      // setTimeoutのID（停止時にclearTimeoutするため。命令内アニメーションのタイマーにも使い回す）
let autoRunStepCount = 0;       // 自動実行中に実行したステップ数
let autoRunIntervalMs = 425;    // 命令と命令の間の待ち時間（速度スライダーで変更。初期値は下のupdateSpeedFromSlider()で上書きされる）
let microStepIntervalMs = 425;  // 1命令内部の各ステップ間の待ち時間（速度スライダーで変更）

// 速度スライダー（0〜100）に対応する、1命令内部のステップ間隔。
// 遅い側と速い側の差がはっきり分かるよう、範囲を広げている。
// スライダー=0〜50（遅い半分）、50〜100（速い半分）で、それぞれ線形に補間する
// （中央のMICRO_INTERVAL_AT_MIDDLEを折れ点にする、2本の直線のつなぎ）。
const MICRO_INTERVAL_AT_SLOWEST = 1500; // スライダー=0（一番左＝最も遅い）
const MICRO_INTERVAL_AT_MIDDLE = 500;   // スライダー=50（中央）
const MICRO_INTERVAL_AT_FASTEST = 80;   // スライダー=100（一番右＝最も速い）
// 命令間の待ち時間は、内部ステップ間隔に対するこの倍率にする。
// 命令の最後のステップを見せた後にもすでに内部ステップ間隔ぶん待っているため、
// 命令間の待ち時間まで長くすると不自然な間があくので、等倍にしている。
const AUTO_RUN_INTERVAL_RATIO = 1;

// --- DOM要素の取得 ---
const runButton = document.getElementById("run-button");
const stepButton = document.getElementById("step-button");
const resetButton = document.getElementById("reset-button");
const resetProgramMemoryButton = document.getElementById("reset-program-memory-button");
const resetDataMemoryButton = document.getElementById("reset-data-memory-button");
const statusEl = document.getElementById("status");

// Aレジスタ・Bレジスタ・プログラムカウンタ・IN/OUTの値を表示していた
// 画面上部のステータス欄は廃止した。レジスタの値は、CPU構成図内の表示
// （diagram-register-*-value。updateDiagramRegisterValues参照）で確認できる。
const inputValuesField = document.getElementById("input-values-field");
const inputValuesPositionEl = document.getElementById("input-values-position");

const programMemoryBody = document.getElementById("program-memory-body");
const dataMemoryBody = document.getElementById("data-memory-body");

const selectedAddressEl = document.getElementById("selected-address");
const instructionButtons = document.querySelectorAll(".instruction-button");
const clearButton = document.getElementById("clear-button");
const insertRowButton = document.getElementById("insert-row-button");
const deleteRowButton = document.getElementById("delete-row-button");
const speedSlider = document.getElementById("speed-slider");
const notationButtons = document.querySelectorAll(".notation-button");

const controlUnitCategoryEl = document.getElementById("control-unit-category");

// --- 描画処理 ---

// 画面上部のステータス欄（Aレジスタ・Bレジスタ・プログラムカウンタの値）は
// 廃止したため、ここでは何もしない。CPU構成図内の表示はupdateDiagramRegisterValues()が
// 別途更新する（renderAll()・applyReveal()の呼び出し箇所を参照）。
function renderRegisters() {}

// 画面上部のIN/OUTの値表示は廃止したため、ここでは何もしない。呼び出し自体は
// 既存のアニメーションのタイミング（applyReveal()の"output"ケースなど）を
// 変更しないよう、そのまま残している。
function renderOutput() {}

// IN命令用：設定済みの入力値のうち、どこまで使ったか（nextIndex/件数）を表示する
function renderInputValues() {
    inputValuesPositionEl.textContent = `(${inputDeviceState.nextIndex}/${inputDeviceState.values.length})`;
}

// 「5, 8, 3」のようなカンマ区切りの文字列を、数値の配列に変換する。
// 空の項目や数値に変換できない項目は読み飛ばす。
function parseInputValues(text) {
    return text
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .map((part) => Number(part))
        .filter((value) => !Number.isNaN(value));
}

inputValuesField.addEventListener("change", () => {
    inputDeviceState.values = parseInputValues(inputValuesField.value);
    // すでに使った位置が、新しい値の件数を超えてしまう場合は安全のため末尾に合わせる
    if (inputDeviceState.nextIndex > inputDeviceState.values.length) {
        inputDeviceState.nextIndex = inputDeviceState.values.length;
    }
    renderInputValues();
});

function renderSelectedAddress() {
    selectedAddressEl.textContent =
        selectedAddress === null ? "未選択" : `${selectedAddress}番地`;
}

// 制御装置の枠内に表示する「（◯◯命令）」を更新する。プログラムメモリ表で選択中の行ではなく、
// 実際に実行中（executingAddress）の命令から求める（実行開始時に更新、実行中・停止中は保持、
// リセットでexecutingAddressがnullに戻ると空になる）。
function renderControlUnitCategory() {
    const instruction =
        executingAddress === null ? null : cpuState.programMemory[executingAddress];
    const category = instruction ? INSTRUCTION_CATEGORY_LABELS[instruction.opcode] : null;
    controlUnitCategoryEl.textContent = category ? `（${category}）` : "";
}

function renderProgramMemory() {
    renderControlUnitCategory();
    programMemoryBody.innerHTML = "";

    cpuState.programMemory.forEach((instruction, address) => {
        const row = document.createElement("tr");

        if (address === selectedAddress) {
            row.classList.add("selected");
        }
        if (!isProgramFinished(cpuState) && address === cpuState.programCounter) {
            row.classList.add("current");
        }
        // 実行中の番地を示す表示。制御装置からこの行へ伸びる黒い矢印
        // （#control-row-connector）の着地点としても使う
        if (address === executingAddress) {
            row.classList.add("executing");
        }
        if (address === jumpTargetAddress) {
            row.classList.add("jump-target");
        }

        const opcodeText = instruction ? instructionLabel(instruction.opcode) : "（未使用）";
        const needsOperand = instruction && !OPCODES_WITHOUT_OPERAND.includes(instruction.opcode);
        const disabledAttr = isAnimating ? "disabled" : "";
        const operandCellHTML = needsOperand
            ? `<input type="number" class="program-memory-operand-input" data-address="${address}" value="${instruction.operand}" ${disabledAttr}>`
            : "-";

        row.innerHTML = `
            <td>${address}</td>
            <td>${opcodeText}</td>
            <td>${operandCellHTML}</td>
        `;

        row.addEventListener("click", () => {
            if (isAnimating) {
                return;
            }
            selectedAddress = address;
            renderProgramMemory();
            renderSelectedAddress();
        });

        programMemoryBody.appendChild(row);
    });

    // 行内のオペランド入力欄：クリックが行選択（表の再描画）に伝播しないようにし、
    // 値が変更されたらそのままプログラムメモリに反映する
    programMemoryBody.querySelectorAll(".program-memory-operand-input").forEach((input) => {
        input.addEventListener("click", (event) => {
            event.stopPropagation();
        });
        input.addEventListener("change", (event) => {
            const address = Number(event.target.dataset.address);
            const value = Number(event.target.value) || 0;
            cpuState.programMemory[address].operand = value;
        });
    });

    // プログラムメモリの行数が変わるとCPU構成図全体の位置・各接続線もずれるため、
    // 表を描き直すたびにまとめて更新し直す
    refreshDiagramConnections();
}

function renderDataMemory() {
    dataMemoryBody.innerHTML = "";

    (dataMemoryDisplayOverride || cpuState.dataMemory).forEach((value, address) => {
        const row = document.createElement("tr");
        if (address === highlightedDataAddress) {
            row.classList.add("accessing");
        }
        const disabledAttr = isAnimating ? "disabled" : "";
        row.innerHTML = `
            <td>${address}</td>
            <td><input type="number" class="data-memory-input" data-address="${address}" value="${value}" ${disabledAttr}></td>
        `;
        dataMemoryBody.appendChild(row);
    });

    dataMemoryBody.querySelectorAll(".data-memory-input").forEach((input) => {
        input.addEventListener("change", (event) => {
            const address = Number(event.target.dataset.address);
            const value = Number(event.target.value) || 0;
            // 実行前の状態として、現在値とスナップショットの両方を更新する
            cpuState.dataMemory[address] = value;
            initialDataMemory[address] = value;
        });
    });

    // データメモリ表の高さそのものは変わらないが、プログラムメモリの行数が
    // 増減すると表全体の縦位置がずれるため、表を描き直すたびにまとめて更新し直す
    refreshDiagramConnections();
}

// データメモリ表のうち、アクセス中の行（番地）だけを強調する（nullで強調を解除）。
// 表を描き直さず、クラスの付け外しだけで切り替える
// （再生中に描き直すと、まだ見せない実行後の値が出てしまうため）。
function setHighlightedDataRow(address) {
    highlightedDataAddress = address;
    Array.from(dataMemoryBody.children).forEach((row, index) => {
        row.classList.toggle("accessing", index === address);
    });
}

// プログラムメモリ表のうち、JUMP命令の移動先の行だけを強調する（nullで強調を解除）
function setJumpTargetRow(address) {
    jumpTargetAddress = address;
    Array.from(programMemoryBody.children).forEach((row, index) => {
        row.classList.toggle("jump-target", index === address);
    });
}

// 命令の取り出し中、実行対象のプログラムメモリの行（.executing）をさらに強調する
// （.fetching。falseで解除）。表を描き直さず、クラスの付け外しだけで切り替える
function setFetchingRow(on) {
    programMemoryBody.querySelectorAll("tr.executing").forEach((row) => {
        row.classList.toggle("fetching", on);
    });
}

// CPU構成図「下側クラスタ」（#diagram-bottom-group。下側共通線・Aレジスタ・
// Bレジスタ・演算器・IN/OUTと、それらを結ぶ矢印をまとめたグループ）の、
// 現在の移動量（SVGのuser unit。元の座標からの差分）。
// updateBottomClusterOffset()が計算し、制御装置と下側クラスタをまたぐ経路
// （updateControlToBottomBusStub()）が参照する。
let bottomClusterOffsetY = 0;

// 上側バス（#diagram-top-bus-group）の、現在の移動量（SVGのuser unit）。
// updateTopBusOffset()が計算し、上側バス → 制御装置の縦矢印
// （updateTopBusToControlStub()）が参照する。
let topBusOffsetY = 0;

// 制御装置・各装置の位置は動かさず、上側バス・下側クラスタ全体・それらへの接続線・
// 実行中の行への矢印をまとめて更新し直す。
// 呼び出し順が重要：まず上側バス・下側クラスタの移動量（updateTopBusOffset・
// updateBottomClusterOffset）を決めてから、その移動量を基準にする他の経路を
// 引き直す必要があるため。
function refreshDiagramConnections() {
    updateTopBusOffset();
    updateTopBusToControlStub();
    updateBottomClusterOffset();
    updateAluLayout();
    updateControlToBottomBusStub();
    updateClusterArrows();
    updateProgmemConnector();
    updateDatamemConnector();
    updateControlToRowConnector();
}

// プログラムメモリの行数が増減すると、データメモリ表の実際の位置（画面上のY座標）が
// 上下にずれる。これに合わせて、CPU構成図の「下側クラスタ」（#diagram-bottom-group。
// 下側共通線・Aレジスタ・Bレジスタ・演算器・IN/OUTと、それらを結ぶ矢印）だけを
// 一体として上下に移動させる。上側共通線・制御装置・プログラムメモリ表は一切動かさない。
// 装置同士の間隔やSVG内部の座標も変更しない（グループにtranslateを掛けるだけ）。
function updateBottomClusterOffset() {
    const group = document.getElementById("diagram-bottom-group");
    const svg = document.getElementById("cpu-diagram");
    const bottomBus = document.getElementById("bottom-bus-line");
    const dataTable = document.querySelector("#data-memory-column table");
    if (!group || !svg || !bottomBus || !dataTable) {
        return;
    }

    // 現在の移動量をいったんリセットしてから測り直す（常に「動かす前」の配置を
    // 基準にして計算し直すことで、移動量がずれて積み重なっていくのを防ぐ）
    group.setAttribute("transform", "translate(0, 0)");

    const svgRect = svg.getBoundingClientRect();
    // viewBoxの幅に対する実際の表示幅の比率。画面上のpx差分をSVGの
    // user unit（d属性やtranslateで使う単位）に変換するために使う
    const scale = svgRect.width / DIAGRAM_VIEWBOX_WIDTH;
    const busRect = bottomBus.getBoundingClientRect();
    const dataRect = dataTable.getBoundingClientRect();

    const busY = (busRect.top + busRect.bottom) / 2;
    // データメモリ表の上端（見出しと0番地の行の境目）に、バスの上側の縁を揃える
    const dataTargetY = dataRect.top + BUS_HALF_WIDTH * scale;

    bottomClusterOffsetY = (dataTargetY - busY) / scale;
    group.setAttribute("transform", `translate(0, ${bottomClusterOffsetY})`);
}

// 演算器（台形。#unit-alu）の形（上辺を0としたときの各頂点）と、上辺からのラベル類の位置
// （SVGのuser unit）。updateAluLayout()が上辺のyを決め、これらを平行移動して配置する。
// A・Bレジスタの間隔を詰めたのに合わせて、左右の入力部分（幅70）の間隔を詰めてある
const ALU_SHAPE_POINTS = [[85, 0], [155, 0], [169, 25], [241, 25], [255, 0], [325, 0], [267, 73], [143, 73]];
const ALU_HEIGHT = 73;
const ALU_LABEL_OFFSET_Y = 39;
const ALU_OPERATOR_OFFSET_Y = 51;
// 下側クラスタ内の、縦の矢印・装置のx座標（IN/OUT・Aレジスタ・Bレジスタの中心）
const X_IO = 410;
const X_REGISTER_A = 110;
const X_REGISTER_B = 290;
// 演算装置の枠（#unit-alu-group-frame）の上端のy（下側クラスタ内の座標。下側バスの上端）
const ALU_GROUP_FRAME_TOP_Y = 388 - BUS_HALF_WIDTH;
// 下側バスの縁から、IN/OUT・A・Bレジスタまでの縦の矢印の長さ。両端に矢印の先端
// （各ARROW_HEAD_LENGTH）があり、数値が動く距離（この長さ − 先端2つぶん）を確保できる長さ。
// A・Bレジスタは同じ長さ・同じ高さにそろえている
const STUB_LENGTH = 64;
// IN/OUTの下端、A・Bレジスタの上端・下端のy（下側クラスタ内の座標）
const IO_BOTTOM_Y = ALU_GROUP_FRAME_TOP_Y - STUB_LENGTH;
const REGISTER_TOP_Y = 388 + BUS_HALF_WIDTH + STUB_LENGTH;
const REGISTER_HEIGHT = 58;
const REGISTER_BOTTOM_Y = REGISTER_TOP_Y + REGISTER_HEIGHT;
// レジスタの下端から演算器の上辺までの、矢印の長さの最小値。先端（ARROW_HEAD_LENGTH）の手前に、
// 数値が動く距離を確保できる長さ。A・Bから演算器への2本は同じ長さになる
const ALU_ARROW_MIN_LENGTH = 64;
// 演算器の上辺の最小値。背景が低すぎる場合でも、レジスタから演算器への矢印が
// 上の長さで収まるよう、これより上には上げない
const ALU_MIN_TOP_Y = REGISTER_BOTTOM_Y + ALU_ARROW_MIN_LENGTH;
// 演算器からAレジスタへ戻る矢印の縦の部分のx。先端（幅ARROW_HEAD_WIDTH）がAレジスタの左端（x=40）と
// 演算装置の枠の左端（x=15）の間に収まる位置にしている
const RETURN_ARROW_X = 40 + ARROW_HEAD_WIDTH / 2 + 4;
// 演算器の底辺と、演算装置の枠の下端との間に残す余白（user unit）。
// 演算器から戻る矢印（太さARROW_WIDTH）が、この間を水平に通れる最小限の大きさにしている
const ALU_BOTTOM_MARGIN_PX = ARROW_WIDTH + 14;
// 演算装置の枠を、CPU構成図の黄色い背景（#diagram-column）の下端（＝データメモリ表の下端。
// #main-columnsのflexの伸縮で、背景はメモリ列と同じ高さまで伸びる）まで下方向に広げ、
// 演算器をその枠の下端からALU_BOTTOM_MARGIN_PXの余白を残す位置まで下げる。
// 演算器へつながる矢印（A・Bから）と、演算器からAレジスタへ戻る矢印も合わせて引き直す。
// 実際の表示位置を毎回測って決めるため、画面幅やプログラムメモリの行数が変わっても揃う。
// 下側クラスタの移動量（bottomClusterOffsetY）を使うので、updateBottomClusterOffset()の後に呼ぶ
function updateAluLayout() {
    const svg = document.getElementById("cpu-diagram");
    const column = document.getElementById("diagram-column");
    const frame = document.getElementById("unit-alu-group-frame");
    const alu = document.getElementById("unit-alu");
    if (!svg || !column || !frame || !alu) {
        return;
    }

    // 前回この関数が背景に付けた最低の高さをいったん外してから測り直す
    // （付けたままだと、一度広げた背景が縮まなくなるため）
    column.style.minHeight = "";

    const svgRect = svg.getBoundingClientRect();
    const scale = svgRect.width / DIAGRAM_VIEWBOX_WIDTH;
    const columnRect = column.getBoundingClientRect();
    // 背景の下の余白（CSSのpx）を、画面上の大きさ（拡大・縮小後）に直す
    const layoutScale = getLayoutScale();
    const paddingBottom = (parseFloat(getComputedStyle(column).paddingBottom) || 0) * layoutScale;
    // 枠線（stroke-width 1.5）の外側が背景の内側の余白（padding）の内に収まる位置
    const frameStrokeHalf = 0.75;

    // 背景の内側の下端を、下側クラスタ内の座標（SVGのuser unit）に換算する
    const contentBottomY = (columnRect.bottom - paddingBottom - svgRect.top) / scale - bottomClusterOffsetY;
    const minFrameBottomY = ALU_MIN_TOP_Y + ALU_HEIGHT + ALU_BOTTOM_MARGIN_PX;
    const frameBottomY = Math.max(contentBottomY - frameStrokeHalf, minFrameBottomY);
    frame.setAttribute("height", frameBottomY - ALU_GROUP_FRAME_TOP_Y);

    // メモリ表を詰めると、表の下端が演算装置（A・B・演算器・戻る矢印）の最小の高さより
    // 上になることがある。そのときは、はみ出させずに、背景（CPU構成図の黄色い部分）の
    // 高さのほうを必要なだけ広げて、枠・演算器を背景の内側に収める
    if (contentBottomY - frameStrokeHalf < minFrameBottomY) {
        const neededBottom =
            svgRect.top + (minFrameBottomY + frameStrokeHalf + bottomClusterOffsetY) * scale + paddingBottom;
        column.style.minHeight = `${Math.ceil((neededBottom - columnRect.top) / layoutScale)}px`;
    }

    const aluBottomY = frameBottomY - ALU_BOTTOM_MARGIN_PX;
    const aluTopY = aluBottomY - ALU_HEIGHT;
    alu.setAttribute("points", ALU_SHAPE_POINTS.map(([x, y]) => `${x},${y + aluTopY}`).join(" "));

    const setY = (id, y) => {
        const el = document.getElementById(id);
        if (el) {
            el.setAttribute("y", y);
        }
    };
    setY("alu-label", aluTopY + ALU_LABEL_OFFSET_Y);
    setY("alu-operator-add", aluTopY + ALU_OPERATOR_OFFSET_Y);
    setY("alu-operator-sub", aluTopY + ALU_OPERATOR_OFFSET_Y);

    // 演算器へつながる矢印（先端は演算器の上辺に当てる。始点はレジスタの下端）
    placeArrow("path-a-to-alu", [[X_REGISTER_A, REGISTER_BOTTOM_Y], [X_REGISTER_A, aluTopY]], { headEnd: true });
    placeArrow("path-b-to-alu", [[X_REGISTER_B, REGISTER_BOTTOM_Y], [X_REGISTER_B, aluTopY]], { headEnd: true });
    // 戻る矢印は、演算器の底辺と枠の下端のちょうど中間の高さを水平に通し、
    // 枠の左側の余白（Aレジスタの左端より外側）を上って、Aレジスタの下端に先端を当てる
    const returnY = (aluBottomY + frameBottomY) / 2;
    placeArrow(
        "path-alu-to-a",
        [[175, aluBottomY], [175, returnY], [RETURN_ARROW_X, returnY], [RETURN_ARROW_X, REGISTER_BOTTOM_Y]],
        { headEnd: true }
    );
}

// 上側バス（#diagram-top-bus-group。位置参照用のtop-bus-line）を、
// updateBottomClusterOffset()と同じ考え方で、プログラムメモリ表の上端を基準に上下に動かす
// （バスの中心線は、表の上端よりTOP_BUS_ABOVE_TABLEぶん上＝表の見出し行の高さ）。
// 実際に見える上側バスは#progmem-row-connector側で、このtop-bus-lineの位置を
// 測って描かれる（updateProgmemConnector()）ため、ここで動かせばそちらも追従する。
function updateTopBusOffset() {
    const group = document.getElementById("diagram-top-bus-group");
    const svg = document.getElementById("cpu-diagram");
    const topBus = document.getElementById("top-bus-line");
    const programTable = document.querySelector("#program-memory-column table");
    if (!group || !svg || !topBus || !programTable) {
        return;
    }

    group.setAttribute("transform", "translate(0, 0)");

    const scale = svg.getBoundingClientRect().width / DIAGRAM_VIEWBOX_WIDTH;
    const busRect = topBus.getBoundingClientRect();
    const tableRect = programTable.getBoundingClientRect();

    const busY = (busRect.top + busRect.bottom) / 2;
    // バスの中心線を、プログラムメモリ表の上端よりTOP_BUS_ABOVE_TABLEぶん上（表の見出し行の
    // 高さ）に置く。こうすると、先端が表の見出し行を指し、実行中の行（0行目を含む）を指す
    // 黒い矢印とバスの矢印の先端が重ならない
    topBusOffsetY = (tableRect.top - TOP_BUS_ABOVE_TABLE * scale - busY) / scale;
    group.setAttribute("transform", `translate(0, ${topBusOffsetY})`);
}

// 画面の表示倍率（CPU構成図SVGのviewBox幅700に対する実際の表示幅の比率）。
// 画面全体のpx座標で描くバス（別SVG）の矢印の太さ・先端を、CPU構成図内の矢印と
// 同じ大きさに揃えるために使う
function getDiagramScale() {
    const svg = document.getElementById("cpu-diagram");
    return svg ? svg.getBoundingClientRect().width / DIAGRAM_VIEWBOX_WIDTH : 1;
}

// シミュレータ全体の拡大・縮小の倍率（fitAppToViewport参照）。画面上の位置（getBoundingClientRect。
// 拡大・縮小後の値）を、#main-columnsの中の座標（拡大・縮小前のpx。別SVGのバスや黒い矢印の
// 座標の単位）に直すときに、この値で割る。拡大・縮小していなければ1。
function getLayoutScale() {
    const mainEl = document.getElementById("main-columns");
    return mainEl && mainEl.offsetWidth ? mainEl.getBoundingClientRect().width / mainEl.offsetWidth : 1;
}

// 上側バス → 制御装置（固定・上端y=CONTROL_UNIT_TOP_Y）の縦矢印。上側バスの移動量ぶん、
// 始点を動かす。始点はバスの中心線（バスの下に隠れる位置）にして、バスとの間に
// 隙間ができないようにする。先端は制御装置の上端に当てる
function updateTopBusToControlStub() {
    placeArrow(
        "path-top-bus-to-control",
        [[250, TOP_BUS_BASE_Y + topBusOffsetY], [250, CONTROL_UNIT_TOP_Y]],
        { headEnd: true, tailHidden: BUS_HALF_WIDTH }
    );
}

// 制御装置（固定・下端y=CONTROL_UNIT_BOTTOM_Y）→ 下側共通線（データメモリの位置に応じて
// y=388から上下する）の縦矢印。下側クラスタの移動量ぶん、長さを伸縮させる。
// バス側の先端は下側バスの上側の縁（中心線よりBUS_HALF_WIDTHぶん上）に当てる
// （バスはCPU構成図より手前に描かれるため、中心線まで伸ばすと先端が隠れてしまう）。
// 制御装置から下側へ指示（信号）が伝わることが分かるよう、先端は下向き（バス側）だけに付ける
// （制御装置側の上向きの先端はない）。JUMP命令でAレジスタの値を制御装置へ送るときも、
// 数値はこの矢印の中を下から上へ動くが、矢印の形は変えない
function updateControlToBottomBusStub() {
    placeArrow(
        "path-control-to-bottom-bus",
        [[250, CONTROL_UNIT_BOTTOM_Y], [250, 388 - BUS_HALF_WIDTH + bottomClusterOffsetY]],
        { headEnd: true }
    );
}

// 下側バス ⇔ IN/OUT・Aレジスタ・Bレジスタの縦矢印（下側クラスタ内の座標）。
// 下側クラスタごとtranslateで動くため、座標自体は移動量に関係なく一定。
// どれも両端に矢印を付け、バス側の先端はバスの縁に当てる。
// 中心線の向きは「バス → 装置」で、数値をその向きに動かすのがLOAD・OUT（reverseで逆向き）
function updateClusterArrows() {
    const busY = 388;
    const busTopY = busY - BUS_HALF_WIDTH;
    const busBottomY = busY + BUS_HALF_WIDTH;
    const options = { headStart: true, headEnd: true };
    placeArrow("path-datamem-to-io", [[X_IO, busTopY], [X_IO, IO_BOTTOM_Y]], options);
    placeArrow("path-datamem-to-a", [[X_REGISTER_A, busBottomY], [X_REGISTER_A, REGISTER_TOP_Y]], options);
    placeArrow("path-datamem-to-b", [[X_REGISTER_B, busBottomY], [X_REGISTER_B, REGISTER_TOP_Y]], options);
}

// CPU構成図の上側バス ⇔ 実際のプログラムメモリ表（#program-memory-column）を、
// 1本の連続した矢印（両端に矢印付きの1つの多角形）としてつなぐ。
// #diagram-columnは幅680px固定・overflow:autoのため、この図形自体をCPU構成図内の
// SVG（#cpu-diagram）には描けない（はみ出した分が画面上で切れて見えなくなる）。
// そのため、CPU構成図とプログラムメモリ表の両方にまたがる別SVG
// （#progmem-row-connector）側に、左端（CPU構成図内のtop-bus-lineの左端の矢印位置）
// から右端（プログラムメモリ表の左端）までの全体を1つの図形として描く。
// top-bus-line自体は見た目には表示しない位置参照用として残し、その
// getBoundingClientRect()で実際の左端の座標を求める。
function updateProgmemConnector() {
    const topBus = document.getElementById("top-bus-line");
    const pmColumn = document.getElementById("program-memory-column");
    const mainEl = document.getElementById("main-columns");
    if (!topBus || !pmColumn || !mainEl) {
        return;
    }

    const mainRect = mainEl.getBoundingClientRect();
    const busRect = topBus.getBoundingClientRect();
    const pmRect = pmColumn.getBoundingClientRect();
    // 画面上の位置（拡大・縮小後）を、このSVGの座標（拡大・縮小前のpx）に直す
    const k = getLayoutScale();

    // 上側バスの左端（top-bus-lineの左端の矢印の先端）から描き始める
    const startX = (busRect.left - mainRect.left) / k;
    const y = ((busRect.top + busRect.bottom) / 2 - mainRect.top) / k;
    const endX = (pmRect.left - mainRect.left) / k + ARROW_TIP_OVERSHOOT;

    placeArrow("path-control-to-progmem", [[startX, y], [endX, y]], {
        headStart: true,
        headEnd: true,
        unit: getDiagramScale() / k,
        fixedWidth: true,
    });
}

// CPU構成図の下側バス ⇔ 実際のデータメモリ表（#data-memory-column）を、
// updateProgmemConnector()と同じ理由・同じ考え方で、1本の連続した矢印
// （両端に矢印付きの1つの多角形）としてつなぐ。下側バス（bottom-bus-line）自体は
// データメモリ表の位置に追従して移動する（updateBottomClusterOffset）ため、
// 常に水平なまま結べる。LOAD・STOREどちらの命令でも同じ1本を使う（方向で色分けしない）。
function updateDatamemConnector() {
    const bottomBus = document.getElementById("bottom-bus-line");
    const dmColumn = document.getElementById("data-memory-column");
    const mainEl = document.getElementById("main-columns");
    if (!bottomBus || !dmColumn || !mainEl) {
        return;
    }

    const mainRect = mainEl.getBoundingClientRect();
    const busRect = bottomBus.getBoundingClientRect();
    const dmRect = dmColumn.getBoundingClientRect();
    const k = getLayoutScale();

    // 下側バスの左端（bottom-bus-lineの左端の矢印の先端）から描き始める
    const startX = (busRect.left - mainRect.left) / k;
    const y = ((busRect.top + busRect.bottom) / 2 - mainRect.top) / k;
    const endX = (dmRect.left - mainRect.left) / k + ARROW_TIP_OVERSHOOT;

    placeArrow("path-datamem-ext-to-table", [[startX, y], [endX, y]], {
        headStart: true,
        headEnd: true,
        unit: getDiagramScale() / k,
        fixedWidth: true,
    });
}
// 制御装置 ⇔ 実行中のプログラムメモリの行への黒い矢印を更新する。
// 始点は制御装置の右辺の中央（getBoundingClientRectで求めた実際の表示位置）に
// 正確に接続し、そこから水平に、プログラムメモリ表の手前
// （CONTROL_ROW_ARROW_TURN_MARGINぶん手前）まで進む。そこで実行中の行の高さまで
// 曲がり、そこから水平に行の左端へ入る、という経路にする。
// 制御装置の右辺の高さ（中央）はIN/OUTの箱よりずっと上にあるため、
// この経路がそれらと重なることはない。実行中の命令がない（executingAddressがnull）
// ときや、対応する行が見つからないときは、矢印そのものを消す。
// SVGの固定座標ではなく、制御装置とプログラムメモリ表の実際の表示位置
// （getBoundingClientRect）を基準に毎回計算し直すため、画面幅や行数が変わっても
// 正しい位置に描き直される。
function updateControlToRowConnector() {
    const connectorPath = document.getElementById("path-control-to-current-row");
    const controlUnit = document.getElementById("unit-control");
    const mainEl = document.getElementById("main-columns");
    const pmColumn = document.getElementById("program-memory-column");
    if (!connectorPath || !controlUnit || !mainEl || !pmColumn) {
        return;
    }

    const rowEl = programMemoryBody.querySelector("tr.executing");
    if (executingAddress === null || !rowEl) {
        connectorPath.setAttribute("d", "");
        return;
    }

    const mainRect = mainEl.getBoundingClientRect();
    const controlRect = controlUnit.getBoundingClientRect();
    const rowRect = rowEl.getBoundingClientRect();
    const pmRect = pmColumn.getBoundingClientRect();

    // 画面上の位置（拡大・縮小後）を、このSVGの座標（拡大・縮小前のpx）に直す
    const k = getLayoutScale();

    // 制御装置の右辺の中央（ここが矢印の始点になる）
    const startX = (controlRect.right - mainRect.left) / k;
    const startY = ((controlRect.top + controlRect.bottom) / 2 - mainRect.top) / k;
    const turnX = (pmRect.left - mainRect.left) / k - CONTROL_ROW_ARROW_TURN_MARGIN;
    const rowY = ((rowRect.top + rowRect.bottom) / 2 - mainRect.top) / k;
    const endX = (pmRect.left - mainRect.left) / k + ARROW_TIP_OVERSHOOT;

    connectorPath.setAttribute(
        "d",
        `M${startX},${startY} L${turnX},${startY} L${turnX},${rowY} L${endX},${rowY}`
    );
}

function renderStatus(message) {
    statusEl.textContent = message;
}

// 命令を実行する「前」の値をコピーしておく（説明文の作成に使う）
function captureSnapshot(state) {
    return {
        registerA: state.registerA,
        registerB: state.registerB,
        dataMemory: [...state.dataMemory],
    };
}

// CPU構成図の矢印のid（<polygon class="bus-arrow">。クラス.activeで白→オレンジ色になり、
// 矢印の本体と先端が一緒に光る。arrows.jsが転送中の数値を内側に表示する）
const PATH_TOP_BUS = "path-control-to-progmem";                     // 上側バス全体（プログラムメモリ側の端まで）
const PATH_TOP_BUS_TO_CONTROL = "path-top-bus-to-control";           // 上側バス → 制御装置の縦矢印
const PATH_CONTROL_TO_BOTTOM_BUS = "path-control-to-bottom-bus";     // 制御装置 → 下側バスの縦矢印（実行中は点滅。signal）
const PATH_BOTTOM_BUS = "path-datamem-ext-to-table";                 // 下側バス全体（データメモリ側の端まで）
const PATH_BUS_TO_A = "path-datamem-to-a";                           // 下側バス ⇔ Aレジスタの縦矢印（向きはバス → A）
const PATH_BUS_TO_B = "path-datamem-to-b";                           // 下側バス ⇔ Bレジスタの縦矢印（向きはバス → B）
const PATH_BUS_TO_IO = "path-datamem-to-io";                         // 下側バス ⇔ IN/OUTの縦矢印（向きはバス → IN/OUT）

// 転送中の数値を矢印の中で動かす時間は、1段階の表示時間のこの割合にする
// （動き終えた数値を、次の段階に移る前に少しの間だけ見せるため）
const TOKEN_TRAVEL_RATIO = 0.85;

// 1命令を複数の処理段階に分け、段階ごとに強調する装置・経路・メモリの行と、
// 矢印の内側を動かす数値を組み立てる。
// どの命令も、最初は共通の「命令の取り出し・解読」（①〜④）から始まり、
// その後は命令ごとの実行の段階が続く（buildExecuteSteps参照）。
// 各段階（step）が持てる項目：
//   units / changedUnits : 強調する装置の箱（changedUnitsは値が書き換わった装置）
//   paths                : その段階で光らせている経路の「全部」。前の段階から引き続き光らせたい
//                          経路も含めて書き、書かれていない経路はこの段階で消える
//                          （矢印を処理の順に1本ずつ足していき、区切りで一度に消すため）
//   fetchRow             : trueなら、実行対象のプログラムメモリの行を「取り出し中」として強調する
//   dataRow              : 強調するデータメモリの行（番地）
//   jumpTarget           : 移動先として強調するプログラムメモリの行（番地）
//   aluOperator          : 強調する演算記号（"add" | "sub"）
//   tokens               : 矢印の内側を動かす転送中の数値の一覧。{ route, value, from, to }
//                          routeはarrows.jsのshowToken参照（矢印の中心線に沿う {arrow, reverse}、
//                          またはバスの中を動く {bus, from, to}）、valueは表示する値、
//                          from/toは経路の何割から何割まで動かすか（省略時は0〜1。
//                          同じ値なら動かさずその位置に置く）。段階が替わると前の数値は消える
//   signal               : trueなら、制御装置から下側バスへの下向きの矢印を点滅させる
//                          （実行の段階すべて。点滅は段階が替わっても途切れず続き、falseの段階で止まる）
//   reveal               : この段階で初めて画面に反映する値（applyReveal参照）
// 実際のCPU状態の書き換えはcontrol-unit.jsのstep()で実行前に済んでいるが、
// 画面上の値はrevealの段階まで古いまま見せる（読み取り・転送の途中では変えない）。
// beforeは実行前の値、cpuState（グローバル）は実行後の値。
function buildAnimationSteps(instruction, before) {
    // --- 全命令共通：命令の取り出し・解読（①〜④） ---
    // 実行中の番地のプログラムメモリ行の強調（.executing）と、制御装置から行へ伸びる
    // 黒い矢印（#control-row-connector）は、アニメーションの開始時から常に出ている。
    // 取り出しの間（①〜④）は、その行をさらに「取り出し中」として強調する。
    const fetchSteps = [
        { units: [], paths: [], fetchRow: true },                                                   // ① 実行対象の行を選ぶ
        { units: [], paths: [PATH_TOP_BUS], fetchRow: true },                                       // ② 上側バスへ命令を読み出す
        { units: [], paths: [PATH_TOP_BUS, PATH_TOP_BUS_TO_CONTROL], fetchRow: true },              // ③ 制御装置へ命令を送る
        { units: ["unit-control"], paths: [PATH_TOP_BUS, PATH_TOP_BUS_TO_CONTROL], fetchRow: true }, // ④ 制御装置が命令を解読する
    ];

    // --- 全命令共通：最後は強調をすべて消して、次の命令へ進む ---
    const doneStep = { units: [], paths: [] };

    // 実行の段階（解読の完了後〜実行の最後）は、すべての命令で共通して
    //  ・制御装置の色を付けたままにする（解読の段階から続けて、完了の段階で元の色に戻る）
    //  ・制御装置から下側バスへの下向きの矢印を点滅させる（制御信号を送り続けていることを示す。
    //    完了の段階で止まって白に戻る。点滅はdiagram.jsのstartControlSignalBlink）
    const executeSteps = buildExecuteSteps(instruction, before).map((step) => ({
        ...step,
        units: step.units.includes("unit-control") ? step.units : ["unit-control", ...step.units],
        signal: true,
    }));

    return [...fetchSteps, ...executeSteps, doneStep];
}

// 命令ごとの実行の段階（取り出し・解読の後、完了の前）を組み立てる。
// 下側バス（データメモリ表 ⇔ CPU構成図）は、左端の矢印からデータメモリ表手前の矢印まで
// 1本の連続したSVGパス（PATH_BOTTOM_BUS）として描かれており、LOAD・STORE・IN・OUTの
// 方向によらずこの1本をそのまま光らせる（強調表示は方向で色分けしない）。
function buildExecuteSteps(instruction, before) {
    const { opcode, operand } = instruction;
    const after = cpuState;

    switch (opcode) {
        case "LOAD_A":
        case "LOAD_B": {
            const r = opcode === "LOAD_A" ? "A" : "B";
            const unit = `unit-${r.toLowerCase()}`;
            const busToReg = r === "A" ? PATH_BUS_TO_A : PATH_BUS_TO_B;
            const value = before.dataMemory[operand];
            return [
                { units: ["unit-control"], paths: [] },
                { units: ["unit-control"], paths: [], dataRow: operand },
                // 値は、データメモリ表側のバスの端から、Aレジスタ（Bレジスタ）の矢印の位置まで進む
                {
                    units: [], paths: [PATH_BOTTOM_BUS], dataRow: operand,
                    tokens: [{ route: { bus: PATH_BOTTOM_BUS, from: "end", to: busToReg }, value }],
                },
                // その位置から、${r}レジスタにつながる矢印の中を、レジスタまで進む
                {
                    units: [], paths: [PATH_BOTTOM_BUS, busToReg], dataRow: operand,
                    tokens: [{ route: { arrow: busToReg }, value }],
                },
                { units: [unit], changedUnits: [unit], reveal: `register${r}` },
            ];
        }
        case "STORE_A":
        case "STORE_B": {
            const r = opcode === "STORE_A" ? "A" : "B";
            const unit = `unit-${r.toLowerCase()}`;
            const busToReg = r === "A" ? PATH_BUS_TO_A : PATH_BUS_TO_B;
            const value = r === "A" ? before.registerA : before.registerB;
            return [
                { units: ["unit-control"], paths: [] },
                { units: ["unit-control", unit], paths: [] },
                // 値は、レジスタにつながる矢印の中をバスへ向かって進む
                {
                    units: [unit], paths: [busToReg],
                    tokens: [{ route: { arrow: busToReg, reverse: true }, value }],
                },
                // バスに入った値は、データメモリ表側のバスの端まで進む
                {
                    units: [], paths: [busToReg, PATH_BOTTOM_BUS], dataRow: operand,
                    tokens: [{ route: { bus: PATH_BOTTOM_BUS, from: busToReg, to: "end" }, value }],
                },
                { units: [], paths: [], dataRow: operand, reveal: "dataMemory" },
            ];
        }
        case "ADD":
        case "SUB": {
            const isAdd = opcode === "ADD";
            const a = before.registerA;
            const b = before.registerB;
            const result = after.registerA;
            return [
                // 制御装置の指示で、AとBの両方のレジスタの値を読み出す
                { units: ["unit-control", "unit-a", "unit-b"], paths: [] },
                // AレジスタとBレジスタから演算器への矢印を同時にオレンジ色にし、
                // それぞれの矢印の中に、AとBの値を同時に出す（まだ動かさない）
                {
                    units: ["unit-a", "unit-b"], paths: ["path-a-to-alu", "path-b-to-alu"],
                    tokens: [
                        { route: { arrow: "path-a-to-alu" }, value: a, from: 0, to: 0 },
                        { route: { arrow: "path-b-to-alu" }, value: b, from: 0, to: 0 },
                    ],
                },
                // AとBの値を、それぞれの矢印の中を同時に演算器へ向かって進ませる
                {
                    units: ["unit-a", "unit-b"], paths: ["path-a-to-alu", "path-b-to-alu"],
                    tokens: [
                        { route: { arrow: "path-a-to-alu" }, value: a },
                        { route: { arrow: "path-b-to-alu" }, value: b },
                    ],
                },
                // 両方の値が演算器に届いたあと、ALUが計算している間、該当する記号（＋/－）だけを強調する
                { units: ["unit-control", "unit-alu"], paths: [], aluOperator: isAdd ? "add" : "sub" },
                // 計算結果が、演算器からAレジスタへ戻る矢印の中を進む
                {
                    units: ["unit-alu"], paths: ["path-alu-to-a"],
                    tokens: [{ route: { arrow: "path-alu-to-a" }, value: result }],
                },
                { units: ["unit-a"], changedUnits: ["unit-a"], reveal: "registerA" },
            ];
        }
        case "IN": {
            const value = after.dataMemory[operand];
            return [
                { units: ["unit-control"], paths: [] },
                { units: ["unit-control", "unit-io"], paths: [] },
                // 入力値は、IN/OUTにつながる矢印の中をバスへ向かって進む
                {
                    units: ["unit-io"], paths: [PATH_BUS_TO_IO],
                    tokens: [{ route: { arrow: PATH_BUS_TO_IO, reverse: true }, value }],
                },
                {
                    units: [], paths: [PATH_BUS_TO_IO, PATH_BOTTOM_BUS], dataRow: operand,
                    tokens: [{ route: { bus: PATH_BOTTOM_BUS, from: PATH_BUS_TO_IO, to: "end" }, value }],
                },
                { units: [], paths: [], dataRow: operand, reveal: "dataMemory" },
            ];
        }
        case "OUT": {
            const value = before.dataMemory[operand];
            return [
                { units: ["unit-control"], paths: [] },
                { units: ["unit-control"], paths: [], dataRow: operand },
                {
                    units: [], paths: [PATH_BOTTOM_BUS], dataRow: operand,
                    tokens: [{ route: { bus: PATH_BOTTOM_BUS, from: "end", to: PATH_BUS_TO_IO }, value }],
                },
                {
                    units: [], paths: [PATH_BOTTOM_BUS, PATH_BUS_TO_IO], dataRow: operand,
                    tokens: [{ route: { arrow: PATH_BUS_TO_IO }, value }],
                },
                { units: ["unit-io"], changedUnits: ["unit-io"], reveal: "output" },
            ];
        }
        case "JUMP_GT_ZERO":
        case "JUMP_Z": {
            const a = before.registerA;
            return [
                { units: ["unit-control", "unit-a"], paths: [] },
                // Aの値は、Aレジスタの矢印 → 下側バス → 制御装置の矢印の順に、1本ずつ進む
                {
                    units: ["unit-a"], paths: [PATH_BUS_TO_A],
                    tokens: [{ route: { arrow: PATH_BUS_TO_A, reverse: true }, value: a }],
                },
                {
                    units: [], paths: [PATH_BUS_TO_A, PATH_BOTTOM_BUS],
                    tokens: [{ route: { bus: PATH_BOTTOM_BUS, from: PATH_BUS_TO_A, to: PATH_CONTROL_TO_BOTTOM_BUS }, value: a }],
                },
                {
                    units: [], paths: [PATH_BUS_TO_A, PATH_BOTTOM_BUS],
                    tokens: [{ route: { arrow: PATH_CONTROL_TO_BOTTOM_BUS, reverse: true }, value: a }],
                },
                { units: ["unit-control"], paths: [] },
                // ジャンプする場合は移動先の行、しない場合は次の行を示す
                { units: ["unit-control"], paths: [], jumpTarget: cpuState.programCounter },
            ];
        }
        default:
            return [];
    }
}
// 1ステップぶんの内容を実際に画面へ反映する。
// stepの計算自体はcontrol-unit.jsのstep()で既に完了しているので、
// ここでは「その結果をいつ見せるか」だけを制御する。
function applyReveal(reveal) {
    switch (reveal) {
        case "registerA":
        case "registerB":
            // 画面上部のレジスタ値表示は廃止したため、CPU構成図内の表示だけを更新する
            updateDiagramRegisterValues(cpuState.registerA, cpuState.registerB);
            break;
        case "dataMemory":
            // この段階で初めて、実行後のデータメモリの値を表に出す
            dataMemoryDisplayOverride = null;
            renderDataMemory();
            break;
        case "output":
            renderOutput();
            break;
        default:
            break;
    }
}

// アニメーション関連の画面表示（経路・装置・データメモリの行・移動先の行・処理段階の文言・
// 実行前の値の表示固定）をすべて元に戻す。停止・リセット・初期表示で使う。
function clearAnimationDisplay() {
    resetDiagramPaths();
    resetDiagramUnits();
    setHighlightedDataRow(null);
    setJumpTargetRow(null);
    setFetchingRow(false);
    stopControlSignalBlink();
    clearTokens();
    dataMemoryDisplayOverride = null;
}

// 1命令のアニメーションを始める直前の表示の準備。
// データメモリ表は、書き込みの段階まで実行前の値を出し続ける（実行後の値は
// step()で既に書き込み済みのため、そのままだと途中で先に見えてしまう）。
function beginAnimationDisplay(before) {
    dataMemoryDisplayOverride = before.dataMemory;
}
// stepsを1つずつ、microStepIntervalMsの間隔で再生する。
// diagram.jsのhighlightDiagramPaths()/highlightDiagramUnits()は呼ぶたびに
// 前回の強調を解除してから今回分を付けるので、ここで前段階の解除を
// 別途行う必要はない。最後まで再生し終えたらonComplete()を呼ぶ。
function playInstructionAnimation(steps, onComplete) {
    let index = 0;

    function playNextStep() {
        if (index >= steps.length) {
            onComplete();
            return;
        }
        const currentStep = steps[index];

        highlightDiagramPaths(currentStep.paths);
        highlightDiagramUnits(currentStep.units, currentStep.changedUnits);
        // ステップに対応する演算記号だけを強調する（該当なしのステップではnullで両方解除）
        highlightAluOperator(currentStep.aluOperator || null);
        setHighlightedDataRow(currentStep.dataRow ?? null);
        setJumpTargetRow(currentStep.jumpTarget ?? null);
        setFetchingRow(Boolean(currentStep.fetchRow));
        // 制御信号（制御装置から下側バスへの矢印）の点滅：実行の段階の間だけ続ける
        if (currentStep.signal) {
            startControlSignalBlink(PATH_CONTROL_TO_BOTTOM_BUS);
        } else {
            stopControlSignalBlink();
        }
        // 転送中の数値：前の段階の数値を消してから、この段階の数値を矢印の中に出して動かす
        clearTokens();
        (currentStep.tokens || []).forEach((token) => {
            showToken(token.route, token.value, {
                from: token.from ?? 0,
                to: token.to ?? 1,
                duration: microStepIntervalMs * TOKEN_TRAVEL_RATIO,
            });
        });
        applyReveal(currentStep.reveal);

        index += 1;
        autoRunTimerId = setTimeout(playNextStep, microStepIntervalMs);
    }

    playNextStep();
}
function renderAll() {
    renderRegisters();
    renderOutput();
    renderInputValues();
    renderProgramMemory();
    renderSelectedAddress();
    renderDataMemory();
    updateDiagramRegisterValues(cpuState.registerA, cpuState.registerB);
}

// 命令編集ボタンの表示テキストを、現在の命令表記モードに合わせて更新する
// （data-opcode属性＝内部識別子は変更しない）。
function renderInstructionButtonLabels() {
    instructionButtons.forEach((button) => {
        button.textContent = instructionLabel(button.dataset.opcode);
    });
}

// --- 命令編集エリアの操作 ---

instructionButtons.forEach((button) => {
    button.addEventListener("click", () => {
        const opcode = button.dataset.opcode;

        if (selectedAddress === null) {
            renderStatus("先にプログラムメモリの番地を選択してください。");
            return;
        }

        const needsOperand = !OPCODES_WITHOUT_OPERAND.includes(opcode);

        cpuState.programMemory[selectedAddress] = needsOperand
            ? { opcode, operand: 0 }
            : { opcode };

        renderStatus(`${selectedAddress}番地に ${instructionLabel(opcode)} を設定しました。`);
        renderProgramMemory();
    });
});

clearButton.addEventListener("click", () => {
    if (selectedAddress === null) {
        renderStatus("先にプログラムメモリの番地を選択してください。");
        return;
    }
    cpuState.programMemory[selectedAddress] = null;
    renderStatus(`${selectedAddress}番地を未使用に戻しました。`);
    renderProgramMemory();
});

// --- プログラムメモリの行の挿入・削除 ---
// 行数が変わるとJUMP先の番地・プログラムカウンタの意味がズレるため、
// 挿入・削除した番地より後ろを指しているものを合わせてずらす。

function shiftJumpTargetsForInsert(insertedAt) {
    cpuState.programMemory.forEach((instruction) => {
        if (instruction && JUMP_OPCODES.includes(instruction.opcode) && instruction.operand >= insertedAt) {
            instruction.operand += 1;
        }
    });
    if (cpuState.programCounter >= insertedAt) {
        cpuState.programCounter += 1;
    }
}

function shiftJumpTargetsForDelete(deletedAt) {
    cpuState.programMemory.forEach((instruction) => {
        if (instruction && JUMP_OPCODES.includes(instruction.opcode) && instruction.operand > deletedAt) {
            instruction.operand -= 1;
        }
    });
    if (cpuState.programCounter > deletedAt) {
        cpuState.programCounter -= 1;
    }
}

function insertBlankRow(address) {
    cpuState.programMemory.splice(address, 0, null);
    shiftJumpTargetsForInsert(address);
    // 実行中の命令を指す矢印も、行の移動に合わせてずらす
    if (executingAddress !== null && executingAddress >= address) {
        executingAddress += 1;
    }
}

function deleteRow(address) {
    cpuState.programMemory.splice(address, 1);
    shiftJumpTargetsForDelete(address);
    // 実行中の命令を指す矢印も、行の移動に合わせてずらす（その行自体が消えたときは矢印も消す）
    if (executingAddress === address) {
        executingAddress = null;
    } else if (executingAddress !== null && executingAddress > address) {
        executingAddress -= 1;
    }
}

insertRowButton.addEventListener("click", () => {
    if (selectedAddress === null) {
        renderStatus("先にプログラムメモリの番地を選択してください。");
        return;
    }
    if (cpuState.programMemory.length >= MAX_PROGRAM_MEMORY_ROWS) {
        renderStatus("最大行数に達しています。");
        return;
    }
    const insertedAt = selectedAddress;
    insertBlankRow(insertedAt);
    renderStatus(`${insertedAt}番地に空行を挿入しました。`);
    renderAll();
});

deleteRowButton.addEventListener("click", () => {
    if (selectedAddress === null) {
        renderStatus("先にプログラムメモリの番地を選択してください。");
        return;
    }
    if (cpuState.programMemory.length <= MIN_PROGRAM_MEMORY_ROWS) {
        renderStatus("これ以上削除できません。");
        return;
    }
    const deletedAddress = selectedAddress;
    deleteRow(deletedAddress);
    if (selectedAddress >= cpuState.programMemory.length) {
        selectedAddress = null;
    }
    renderStatus(`${deletedAddress}番地を削除しました。`);
    renderAll();
});

// --- 速度スライダー ---
// autoRunIntervalMs / microStepIntervalMsを書き換えるだけ。
// runAutoStep() / playInstructionAnimation()が次のステップを
// 予約するたびにこの変数を読み直すので、CPUの状態や実行結果には
// 影響を与えず、次のステップ以降から新しい速度が反映される。
// 自動実行中でも操作できるよう、無効化の対象には含めない。
// （「ゆっくり／標準／速め」といった区分や「○○ms/ステップ」の数値表示は廃止したため、
// 表示用のラベルは作らず、内部の間隔（ms）を更新するだけにしている）
function updateSpeedFromSlider() {
    const sliderValue = Number(speedSlider.value); // 0〜100

    // スライダー=0で最も遅く(MICRO_INTERVAL_AT_SLOWEST)、
    // スライダー=50で中央(MICRO_INTERVAL_AT_MIDDLE)、
    // スライダー=100で最も速く(MICRO_INTERVAL_AT_FASTEST)になるよう、
    // 0〜50と50〜100の2つの区間に分けてそれぞれ線形に補間する
    if (sliderValue <= 50) {
        const ratio = sliderValue / 50; // 0〜1（0〜50の範囲内での割合）
        microStepIntervalMs = Math.round(
            MICRO_INTERVAL_AT_SLOWEST + ratio * (MICRO_INTERVAL_AT_MIDDLE - MICRO_INTERVAL_AT_SLOWEST)
        );
    } else {
        const ratio = (sliderValue - 50) / 50; // 0〜1（50〜100の範囲内での割合）
        microStepIntervalMs = Math.round(
            MICRO_INTERVAL_AT_MIDDLE + ratio * (MICRO_INTERVAL_AT_FASTEST - MICRO_INTERVAL_AT_MIDDLE)
        );
    }
    // 命令間の待ち時間は、内部ステップ間隔に連動させる
    autoRunIntervalMs = Math.round(microStepIntervalMs * AUTO_RUN_INTERVAL_RATIO);
}

speedSlider.addEventListener("input", updateSpeedFromSlider);

// --- 命令表記の切り替えボタン ---
// 表示だけを切り替える。opcode文字列やcpuStateなどCPUの実行状態には
// 一切触れないため、自動実行中でも操作可能にしている
// （setControlsDisabledDuringAnimationの無効化対象にも含めていない）。
notationButtons.forEach((button) => {
    button.addEventListener("click", () => {
        const targetMode = button.dataset.mode;
        if (targetMode === notationMode) {
            return;
        }

        notationMode = targetMode;
        notationButtons.forEach((b) => b.classList.remove("selected"));
        button.classList.add("selected");
        renderInstructionButtonLabels();
        renderProgramMemory();
        setAluNotationMode(notationMode);
    });
});

// --- 実行系ボタン ---

// 「1行実行」「リセット」「命令編集」「メモリの直接編集」を操作できないようにする
// （アニメーション再生中に触られると、実行中の状態と食い違うため）。
// 自動実行中は「実行」ボタン（＝停止ボタン）だけは押せるように、対象から外す。
// プログラムメモリ／データメモリの入力欄のdisabledは、
// renderProgramMemory() / renderDataMemory() 側でisAnimatingを見て
// 付け外ししているので、ここでは再描画を呼ぶだけでよい。
function setControlsDisabledDuringAnimation(disabled) {
    isAnimating = disabled;
    stepButton.disabled = disabled;
    resetButton.disabled = disabled;
    // メモリ専用のリセットボタンも、命令の実行中（アニメーション中）は押せないようにする
    resetProgramMemoryButton.disabled = disabled;
    resetDataMemoryButton.disabled = disabled;
    instructionButtons.forEach((button) => {
        button.disabled = disabled;
    });
    clearButton.disabled = disabled;
    insertRowButton.disabled = disabled;
    deleteRowButton.disabled = disabled;
    inputValuesField.disabled = disabled;
    if (!isAutoRunning) {
        runButton.disabled = disabled;
    }
    renderProgramMemory();
    renderDataMemory();
}

// 自動実行を停止する（正常終了・上限到達・ユーザーによる停止のいずれでも呼ぶ）
function finishAutoRun(message) {
    if (autoRunTimerId !== null) {
        clearTimeout(autoRunTimerId);
        autoRunTimerId = null;
    }
    isAutoRunning = false;
    runButton.textContent = "実行";

    // 停止した時点で、control-unit.jsのstep()による1命令ぶんの実行は
    // 既に完了していることがある（アニメーションの途中で止めた場合など）。
    // 画面表示がCPU内部の実際の状態と食い違わないよう、必ず同期を取り直す。
    clearAnimationDisplay();
    renderAll();

    setControlsDisabledDuringAnimation(false);
    renderStatus(message);
}

// 自動実行の1命令分。step()実行→1命令ぶんのアニメーション再生→
// 完了後にautoRunIntervalMsだけ待って次の呼び出しを予約する。
function runAutoStep() {
    if (isProgramFinished(cpuState)) {
        finishAutoRun(`実行が完了しました。（${autoRunStepCount}ステップ実行）`);
        return;
    }

    const executedAddress = cpuState.programCounter;
    const instruction = cpuState.programMemory[executedAddress];

    const before = captureSnapshot(cpuState);

    const result = step(cpuState, outputDeviceState, inputDeviceState);
    if (result.error) {
        // IN命令で入力値が不足した場合など。
        // PCは進んでいない（この命令は未実行）ので、表示をCPUの実際の状態に合わせ直して、
        // 安全に自動実行を止める
        finishAutoRun(result.error);
        return;
    }
    autoRunStepCount += 1;

    // この命令の実行開始時に、プログラムメモリ表の矢印をこの命令の行へ移す
    executingAddress = executedAddress;
    beginAnimationDisplay(before);
    renderProgramMemory();

    const steps = buildAnimationSteps(instruction, before);
    playInstructionAnimation(steps, () => {
        dataMemoryDisplayOverride = null;
        renderAll();
        renderStatus(`${executedAddress}番地を実行しました。（自動実行中）`);
        // 無限ループ対策：control-unit.jsのrun()と同じ上限（DEFAULT_MAX_STEPS）を使う
        if (autoRunStepCount >= DEFAULT_MAX_STEPS) {
            finishAutoRun("実行回数が上限に達しました。無限ループの可能性があります。");
            return;
        }

        autoRunTimerId = setTimeout(runAutoStep, autoRunIntervalMs);
    });
}

function startAutoRun() {
    autoRunStepCount = 0;
    isAutoRunning = true;
    runButton.textContent = "停止";
    setControlsDisabledDuringAnimation(true);
    runAutoStep();
}

runButton.addEventListener("click", () => {
    if (isAutoRunning) {
        finishAutoRun("実行を停止しました。");
    } else {
        startAutoRun();
    }
});

stepButton.addEventListener("click", () => {
    if (isProgramFinished(cpuState)) {
        renderStatus("プログラムは既に終了しています。");
        return;
    }

    const executedAddress = cpuState.programCounter;
    const instruction = cpuState.programMemory[executedAddress];

    const before = captureSnapshot(cpuState);

    const result = step(cpuState, outputDeviceState, inputDeviceState);
    if (result.error) {
        // IN命令で入力値が不足した場合など。
        // PCは進んでいない（この命令は未実行）ので、アニメーションは再生せず、
        // エラーを表示するだけにする
        renderStatus(result.error);
        return;
    }

    // この命令の実行開始時に、プログラムメモリ表の矢印をこの命令の行へ移す
    // （この後のsetControlsDisabledDuringAnimation()が表を描き直すので、その前に設定する）
    executingAddress = executedAddress;
    beginAnimationDisplay(before);
    setControlsDisabledDuringAnimation(true);

    const steps = buildAnimationSteps(instruction, before);
    playInstructionAnimation(steps, () => {
        dataMemoryDisplayOverride = null;
        renderAll();
        renderStatus(`${executedAddress}番地を実行しました。`);
        setControlsDisabledDuringAnimation(false);
    });
});

resetButton.addEventListener("click", () => {
    // 実行状態だけを初期化し、プログラムメモリは保持する
    cpuState.registerA = 0;
    cpuState.registerB = 0;
    cpuState.programCounter = 0;
    cpuState.dataMemory = [...initialDataMemory];
    outputDeviceState = createOutputDeviceState();
    // IN命令の入力値はそのまま残し、使用位置だけを最初に戻す
    rewindInputDeviceState(inputDeviceState);
    executingAddress = null;

    clearAnimationDisplay();
    renderAll();
    renderStatus("リセットしました。");
});

// --- メモリ専用のリセットボタン ---
// 画面上部の「リセット」（実行状態だけを最初に戻す）とは別に、プログラムメモリ・データメモリの
// 中身そのものを、それぞれ個別に初期状態へ戻す。命令の実行中はボタン自体が押せない。

// プログラムメモリ：入力したすべての命令（番地の指定を含む）を消し、全行を未使用に戻す。
// データメモリ・レジスタの値は変えない。消した命令を指していた実行位置の表示
// （実行中の行・プログラムカウンタ・選択中の番地）は、いっしょに最初の状態へ戻す
resetProgramMemoryButton.addEventListener("click", () => {
    if (isAnimating) {
        return;
    }
    cpuState.programMemory.fill(null);
    cpuState.programCounter = 0;
    selectedAddress = null;
    executingAddress = null;

    clearAnimationDisplay();
    renderProgramMemory();
    renderSelectedAddress();
    renderStatus("プログラムメモリをすべて未使用に戻しました。");
});

// データメモリ：すべての値を0に戻す。プログラムメモリの命令は変えない。
// 画面上部の「リセット」が戻す先（initialDataMemory）も0にそろえる
// （表の入力欄で値を直接書き換えたときと同じ扱い）
resetDataMemoryButton.addEventListener("click", () => {
    if (isAnimating) {
        return;
    }
    cpuState.dataMemory.fill(0);
    initialDataMemory.fill(0);

    renderDataMemory();
    renderStatus("データメモリの値をすべて0に戻しました。");
});

// --- 画面サイズに合わせた拡大・縮小（レスポンシブ） ---
// #app（設計どおりの大きさ）に、ブラウザの表示領域に収まる倍率をtransform: scale()で掛ける。
// 倍率は、幅（設計の幅が表示幅に収まる倍率）と高さ（初期状態の10行の高さが表示高さに
// 収まる倍率）の小さいほう。これにより、ブラウザを半分の大きさにしても、横スクロールなしで
// 全体が表示され、初期状態では縦スクロールも出ない。行を増やして設計より背が高くなったときは、
// 倍率は変えずに、ページ全体の縦スクロールで見る。
// 拡大・縮小後の大きさだけの場所を取る枠（#app-viewport）の幅・高さを合わせて設定する。
const APP_MIN_SCALE = 0.4;
const APP_MAX_SCALE = 1.25;
// 倍率を決めるときの基準にする、初期状態（プログラムメモリ・データメモリとも10行）の高さ
let appBaseHeight = null;

function fitAppToViewport() {
    const viewport = document.getElementById("app-viewport");
    const app = document.getElementById("app");
    if (!viewport || !app) {
        return;
    }
    if (appBaseHeight === null) {
        appBaseHeight = app.offsetHeight;
    }

    const bodyStyle = getComputedStyle(document.body);
    const availableWidth =
        document.documentElement.clientWidth -
        (parseFloat(bodyStyle.paddingLeft) || 0) -
        (parseFloat(bodyStyle.paddingRight) || 0);
    const availableHeight =
        window.innerHeight -
        (parseFloat(bodyStyle.paddingTop) || 0) -
        (parseFloat(bodyStyle.paddingBottom) || 0);

    // 設計の幅。中身が#appの幅からはみ出しているとき（scrollWidth）は、はみ出し分も含める
    const designWidth = Math.max(app.offsetWidth, app.scrollWidth);
    const fitScale = Math.min(availableWidth / designWidth, availableHeight / appBaseHeight);
    const scale = Math.min(Math.max(fitScale, APP_MIN_SCALE), APP_MAX_SCALE);

    app.style.transform = `scale(${scale})`;
    viewport.style.width = `${designWidth * scale}px`;
    viewport.style.height = `${app.offsetHeight * scale}px`;

    // 倍率が変わると、画面上の位置から求めている矢印・バスの座標も変わるため、引き直す
    refreshDiagramConnections();
}

// --- 初期表示 ---
updateSpeedFromSlider();
renderInstructionButtonLabels();
setAluNotationMode(notationMode);
renderAll();
clearAnimationDisplay();
fitAppToViewport();

// ブラウザの大きさが変わったら、倍率と矢印の位置を合わせ直す
window.addEventListener("resize", fitAppToViewport);
// 行の挿入・削除などで#appの高さが変わったときは、場所を取る枠の高さを合わせ直す
if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
        const viewport = document.getElementById("app-viewport");
        const app = document.getElementById("app");
        const scale = parseFloat(app.style.transform.replace(/[^0-9.]/g, "")) || 1;
        viewport.style.height = `${app.offsetHeight * scale}px`;
    }).observe(document.getElementById("app"));
}
