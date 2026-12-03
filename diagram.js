/**
 * diagram.js
 *
 * CPU構成図（SVG）のハイライト表示だけを担当するファイルです。
 * 「どの命令のときにどの経路を光らせるか」という意味づけは script.js 側
 * （buildExplanation() が返す paths 配列）で決めます。
 * このファイルは「渡された経路idを光らせる／全部消す」ことだけを行い、
 * CPUのロジック（cpu-state.js / output-device-state.js / alu.js /
 * control-unit.js）には一切関知しません。
 *
 * 現段階では、渡された経路をすべて同時に光らせるだけですが、
 * 将来「フェッチ→実行」の順にアニメーションさせたくなった場合は、
 * highlightDiagramPaths() の呼び出し方（例：フェッチ経路を先に光らせ、
 * 少し遅れて実行経路を光らせる）を変えるだけで対応できるように、
 * ハイライト処理そのものは経路idを受け取るだけの単純な形にしてあります。
 */

// 図の中の経路（矢印。線と矢印の先端が一体になった<polygon class="bus-arrow">）を
// すべて元の状態（未強調＝白）に戻す
function resetDiagramPaths() {
    document.querySelectorAll(".bus-arrow").forEach((path) => {
        path.classList.remove("active");
    });
}

// 指定された経路id（配列）だけをハイライトする
function highlightDiagramPaths(pathIds) {
    resetDiagramPaths();
    (pathIds || []).forEach((id) => {
        const path = document.getElementById(id);
        if (path) {
            path.classList.add("active");
        }
    });
}

// --- 制御信号の点滅 ---
// 命令を実行している間、制御装置から下側バスへの下向きの矢印を、オレンジ色と白色で
// 交互に点滅させ、制御信号を送り続けていることを示す。
// ほかの矢印の強調（.active）とは別のクラス（.blink-on）で色を切り替えるため、
// 段階が替わってresetDiagramPaths()が.activeを外しても、点滅は途切れない。
const CONTROL_SIGNAL_BLINK_INTERVAL_MS = 300;
let controlSignalBlinkTimerId = null;
let controlSignalBlinkPathId = null;

// pathIdの矢印の点滅を始める。すでに点滅中なら何もしない（連続実行で命令が替わっても、
// タイマーが重複して動いたり、点滅の周期が途中でずれたりしない）。
// 始めた瞬間はオレンジ色で、そこから300msごとに白とオレンジ色を入れ替える。
function startControlSignalBlink(pathId) {
    if (controlSignalBlinkTimerId !== null) {
        return;
    }
    const path = document.getElementById(pathId);
    if (!path) {
        return;
    }
    controlSignalBlinkPathId = pathId;
    path.classList.add("blinking", "blink-on");
    controlSignalBlinkTimerId = setInterval(() => {
        path.classList.toggle("blink-on");
    }, CONTROL_SIGNAL_BLINK_INTERVAL_MS);
}

// 点滅を止め、矢印を白色（通常の状態）に戻す。点滅していないときに呼んでも何も起きない
function stopControlSignalBlink() {
    if (controlSignalBlinkTimerId !== null) {
        clearInterval(controlSignalBlinkTimerId);
        controlSignalBlinkTimerId = null;
    }
    if (controlSignalBlinkPathId !== null) {
        const path = document.getElementById(controlSignalBlinkPathId);
        if (path) {
            path.classList.remove("blinking", "blink-on");
        }
        controlSignalBlinkPathId = null;
    }
}
// 図の中の装置の箱をすべて元の状態（未強調）に戻す
function resetDiagramUnits() {
    document.querySelectorAll(".cpu-unit-box").forEach((box) => {
        box.classList.remove("active", "changed");
    });
    resetAluOperatorHighlight();
}

// 指定された装置id（配列）をハイライトする。
// changedUnitIds に含まれる装置は、実際に値が書き換わった装置として
// （activeより強い）"changed"クラスも追加で付ける。
function highlightDiagramUnits(unitIds, changedUnitIds) {
    resetDiagramUnits();
    (unitIds || []).forEach((id) => {
        const unit = document.getElementById(id);
        if (unit) {
            unit.classList.add("active");
        }
    });
    (changedUnitIds || []).forEach((id) => {
        const unit = document.getElementById(id);
        if (unit) {
            unit.classList.add("active", "changed");
        }
    });
}

// ALU（演算器）まわりの表示は、元のシミュレータ画像に合わせて「＋」「－」の記号と
// 「演算器」ラベルを常時表示する構成にしたため、命令表記モードによる切り替えは行わない。
// 呼び出し側（script.js）との互換のため関数自体は残し、モード切り替え時に
// 「＋」「－」の発光状態だけをリセットする（古いハイライトが残らないようにするため）。
function setAluNotationMode(mode) {
    resetAluOperatorHighlight();
}

// 「＋」「－」記号の強調（発光）をすべて解除し、両方とも通常表示に戻す
function resetAluOperatorHighlight() {
    const addEl = document.getElementById("alu-operator-add");
    const subEl = document.getElementById("alu-operator-sub");
    if (addEl) {
        addEl.classList.remove("active");
    }
    if (subEl) {
        subEl.classList.remove("active");
    }
}

// operator（"add" | "sub" | null）に応じて、該当する記号だけを強調する。
// それ以外は必ず通常表示に戻すため、まず両方の強調を解除してから付け直す。
function highlightAluOperator(operator) {
    resetAluOperatorHighlight();
    if (operator === "add") {
        const addEl = document.getElementById("alu-operator-add");
        if (addEl) {
            addEl.classList.add("active");
        }
    } else if (operator === "sub") {
        const subEl = document.getElementById("alu-operator-sub");
        if (subEl) {
            subEl.classList.add("active");
        }
    }
}

// CPU構成図の中のAレジスタ・Bレジスタの箱に、現在の値を表示する
function updateDiagramRegisterValues(registerA, registerB) {
    const aValueEl = document.getElementById("diagram-register-a-value");
    const bValueEl = document.getElementById("diagram-register-b-value");
    if (aValueEl) {
        aValueEl.textContent = registerA;
    }
    if (bValueEl) {
        bValueEl.textContent = registerB;
    }
}