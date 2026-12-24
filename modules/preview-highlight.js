let measureCtx = null;

function collectImageChars(item) {
    const img = item.querySelector("img");
    const layout = $(item).data("ttiTextLayout");
    const rect = img?.getBoundingClientRect();
    const imageWidth = Number(item.dataset.imgWidth);
    if (!layout || !img?.naturalWidth || !rect.width || !imageWidth) return [];
    const scale = rect.width / imageWidth;
    measureCtx ||= document.createElement("canvas").getContext("2d");
    measureCtx.letterSpacing = layout.letterSpacing;
    return layout.boxes.flatMap((box) => {
        measureCtx.font = box.font;
        const top = rect.top + (box.y - box.fontSize + 2) * scale;
        const bottom = top + box.fontSize * scale;
        let start = box.start;
        let prefix = "";
        let left = rect.left + box.x * scale;
        return Array.from(box.text).map((char) => {
            prefix += char;
            const right = rect.left + (box.x + measureCtx.measureText(prefix).width) * scale;
            const entry = {start, end: start + char.length, left, right, top, bottom};
            start = entry.end;
            left = right;
            return entry;
        });
    });
}

function collectHtmlChars(panel, plain) {
    const chars = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    let cursor = 0;
    while (walker.nextNode()) {
        const node = walker.currentNode;
        for (let i = 0; i < node.length; i++) {
            const found = plain.indexOf(node.data[i], cursor);
            if (found < 0) continue;
            cursor = found + 1;
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const rect = range.getClientRects()[0];
            if (rect?.width) chars.push({start: found, end: found + 1, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom});
        }
    }
    return chars;
}

function findNearestChar(chars, x, y) {
    let nearest = null;
    chars.forEach((char) => {
        const dy = Math.max(char.top - y, y - char.bottom, 0);
        const dx = Math.max(char.left - x, x - char.right, 0);
        if (!nearest || dy < nearest.dy - 0.5 || (Math.abs(dy - nearest.dy) <= 0.5 && dx < nearest.dx)) nearest = {...char, dx, dy, after: x > (char.left + char.right) / 2};
    });
    return nearest;
}

function expandToWord(plain, start, end) {
    let from = start;
    let to = end;
    while (from < to && /\s/.test(plain[from])) from++;
    while (to > from && /\s/.test(plain[to - 1])) to--;
    if (from === to) return null;
    while (from > 0 && !/\s/.test(plain[from - 1])) from--;
    while (to < plain.length && !/\s/.test(plain[to])) to++;
    return [from, to];
}

export function setupPreviewHighlighter(options) {
    const {getPens, getActivePen, setActivePen, getRenderedText, prepare, paint, eraseAt, undo, canUndo} = options;
    const root = document.querySelector(".text-to-image-converter-settings");
    const stage = root?.querySelector(".tti-preview-stage");
    const toggle = document.getElementById("tti_preview_pen");
    const bar = document.getElementById("tti_preview_pen_bar");
    if (!stage || !toggle || !bar) return null;
    const palette = bar.querySelector(".tti-highlight-palette");
    const undoButton = bar.querySelector("[data-pen-undo]");
    const eraseButton = bar.querySelector("[data-pen-erase]");
    let erasing = false;
    let queue = Promise.resolve();
    let drag = null;

    const isActive = () => root.classList.contains("tti-paint-mode");

    function syncBar() {
        palette.replaceChildren(
            ...getPens().map((pen) => {
                const button = document.createElement("button");
                button.type = "button";
                button.dataset.tag = pen.name;
                button.title = pen.label;
                button.setAttribute("aria-label", `${pen.label} 선택`);
                button.classList.toggle("active", !erasing && pen.name === getActivePen());
                button.style.setProperty("--palette-color", pen.color);
                return button;
            }),
        );
        eraseButton.classList.toggle("active", erasing);
        eraseButton.setAttribute("aria-pressed", String(erasing));
        undoButton.disabled = !canUndo();
    }

    function setActive(active) {
        drag?.layer.remove();
        drag = null;
        erasing = false;
        root.classList.toggle("tti-paint-mode", active);
        toggle.classList.toggle("active", active);
        toggle.setAttribute("aria-pressed", String(active));
        bar.hidden = !active;
        if (!active) return;
        prepare();
        syncBar();
    }

    function run(task) {
        queue = queue
            .then(task)
            .catch((error) => console.warn("형광펜 적용 실패:", error))
            .then(syncBar);
    }

    function getTarget(eventTarget) {
        const item = eventTarget.closest(".image-preview-item.current");
        if (!item || eventTarget.closest(".download-btn, .tti-bottom-bar")) return null;
        const html = item.querySelector(".html-render-preview");
        if (!html) return {item, scroller: item.querySelector(".tti-image-scroll"), panelIndex: 0, collect: () => collectImageChars(item)};
        const panels = Array.from(html.querySelectorAll(".tti-content"));
        const panelIndex = panels.findIndex((panel) => panel.getClientRects().length > 0);
        if (panelIndex < 0) return null;
        return {item, scroller: html, panelIndex, collect: (plain) => collectHtmlChars(panels[panelIndex], plain)};
    }

    function getRange(current) {
        const {anchor, precise, rendered} = drag;
        if (precise) {
            const from = anchor.after ? anchor.end : anchor.start;
            const to = current.after ? current.end : current.start;
            return from === to ? null : [Math.min(from, to), Math.max(from, to)];
        }
        return expandToWord(rendered.plain, Math.min(anchor.start, current.start), Math.max(anchor.end, current.end));
    }

    function drawRange() {
        const {layer, chars, range} = drag;
        layer.replaceChildren();
        if (!layer.isConnected) {
            drag.scroller = stage.querySelector(".image-preview-item.current :is(.html-render-preview, .tti-image-scroll)");
            drag.scroller?.append(layer);
        }
        const scroller = drag.scroller;
        if (!range || !scroller) return;
        const box = scroller.getBoundingClientRect();
        const rows = [];
        chars.forEach((char) => {
            if (char.start < range[0] || char.end > range[1]) return;
            const row = rows[rows.length - 1];
            if (row && Math.abs(row.top - char.top) < 1 && char.left >= row.left) row.right = Math.max(row.right, char.right);
            else rows.push({...char});
        });
        rows.forEach((row) => {
            const mark = document.createElement("i");
            Object.assign(mark.style, {
                left: `${row.left - box.left - scroller.clientLeft + scroller.scrollLeft}px`,
                top: `${row.top - box.top - scroller.clientTop + scroller.scrollTop}px`,
                width: `${row.right - row.left}px`,
                height: `${row.bottom - row.top}px`,
            });
            layer.append(mark);
        });
    }

    stage.addEventListener("pointerdown", (event) => {
        if (!isActive() || drag || event.button !== 0) return;
        const target = getTarget(event.target);
        const rendered = target && getRenderedText(target.panelIndex);
        if (!rendered) return;
        const precise = event.pointerType !== "touch";
        const chars = target.collect(rendered.plain);
        const wordChars = chars.filter((char) => !/\s/.test(rendered.plain[char.start]));
        const word = findNearestChar(wordChars, event.clientX, event.clientY);
        const anchor = precise ? findNearestChar(chars, event.clientX, event.clientY) : word;
        if (!word || word.dy > (word.bottom - word.top) * 1.5) return;
        const layer = document.createElement("div");
        layer.className = `tti-paint-layer${erasing ? " erasing" : ""}`;
        const pen = getPens().find((item) => item.name === getActivePen());
        layer.style.setProperty("--palette-color", pen?.color || "transparent");
        target.scroller.append(layer);
        drag = {...target, id: event.pointerId, x: event.clientX, y: event.clientY, precise, moved: false, rendered, chars, targets: precise ? chars : wordChars, anchor, word, layer, range: expandToWord(rendered.plain, word.start, word.end)};
        if (precise) event.preventDefault();
        stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener("pointermove", (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
        drag.moved = true;
        const current = findNearestChar(drag.targets, event.clientX, event.clientY);
        drag.range = current && getRange(current);
        drawRange();
    });
    stage.addEventListener("pointerup", (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        const {moved, range, rendered, layer, panelIndex, word} = drag;
        const isNearTap = word.dy <= (word.bottom - word.top) * 0.6 && word.dx <= word.bottom - word.top;
        drag = null;
        if (!range || (!moved && !isNearTap)) {
            layer.remove();
            return;
        }
        const start = rendered.starts[range[0]];
        const end = rendered.ends[range[1] - 1];
        const erase = erasing;
        run(async () => {
            if (erase && !moved) await eraseAt(panelIndex, start, end);
            else await paint(panelIndex, start, end, erase ? null : getActivePen());
            layer.remove();
        });
    });
    stage.addEventListener("pointercancel", (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        drag.layer.remove();
        drag = null;
    });
    stage.addEventListener("contextmenu", (event) => {
        if (isActive() && event.target.closest(".image-preview-item")) event.preventDefault();
    });
    toggle.addEventListener("click", () => setActive(!isActive()));
    palette.addEventListener("click", (event) => {
        const tag = event.target.closest("button")?.dataset.tag;
        if (!tag) return;
        erasing = false;
        setActivePen(tag);
        syncBar();
    });
    eraseButton.addEventListener("click", () => {
        erasing = !erasing;
        syncBar();
    });
    undoButton.addEventListener("click", () => run(undo));
    return {
        isActive,
        close: () => setActive(false),
        sync: () => {
            if (isActive()) syncBar();
        },
        undo: () => run(undo),
    };
}
